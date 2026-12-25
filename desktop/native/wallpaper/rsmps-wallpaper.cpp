// rsmps-wallpaper.exe: the Windows side of the RSMPS live wallpaper. It puts a window of the wallpaper process behind the
// desktop icons and says when something covers the desktop. The contract is in docs/WALLPAPER.md; built by build.ps1.
//
//   rsmps-wallpaper.exe attach <hwnd>  attaches the window (hwnd in decimal) to the primary monitor and stays running.
//                                      Prints one event per line: "attached raised|classic", "cover none|maximized|fullscreen",
//                                      "lost" (exit 3), "error <words>" (exit 1). Closing stdin detaches the window, exit 0.
//   rsmps-wallpaper.exe inspect        prints the desktop window tree, for bug reports
//   rsmps-wallpaper.exe self-test      tests the pure decisions, exit 0 or 1
//
// All coordinates are physical pixels (the process is per-monitor DPI aware).

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <dwmapi.h>
#include <shellapi.h>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

// Older SDK and mingw headers do not have all of these.
static const DWORD kNoRedirectionBitmap = 0x00200000; // WS_EX_NOREDIRECTIONBITMAP
static const DWORD kCloakedAttribute = 14;            // DWMWA_CLOAKED
static const DWORD kFrameBoundsAttribute = 9;         // DWMWA_EXTENDED_FRAME_BOUNDS
static const UINT kSpawnWorkerMessage = 0x052C;       // undocumented: makes Explorer create the wallpaper WorkerW

static const DWORD kAttachTimeoutMs = 20000; // at login Explorer may not be ready yet
static const DWORD kTickMs = 500;
static const int kTicksPerReassert = 4;      // every ~2 s

// ---------------------------------------------------------------------------------------------------------------------
// Pure decisions, over plain structs so that self-test can run them without a desktop.

// One window of the desktop tree. The list is in z-order, top first, for top-level windows and for each parent's children.
struct DeskWin
{
    uintptr_t handle;
    uintptr_t parent; // 0 for a top-level window
    std::wstring cls;
    DWORD pid;
    DWORD style;
    DWORD exStyle;
    RECT rect;
};

enum class LayoutKind { None, Classic, Raised };

struct Layout
{
    LayoutKind kind;
    uintptr_t parent;  // the window ours becomes a child of
    uintptr_t defView; // raised only: ours goes directly under it
    uintptr_t worker;  // raised only: Explorer's wallpaper layer below ours, 0 while there is none
};

struct CoverWin
{
    std::wstring cls;
    bool visible;
    bool minimized;
    bool cloaked;
    bool zoomed;
    bool ours;
    bool perPixelAlpha; // layered, but without window-wide attributes
    bool colorKey;
    BYTE alpha;
    DWORD exStyle;
    RECT rect;
};

enum class Cover { None, Maximized, Fullscreen };

static bool contains(const RECT& outer, const RECT& inner)
{
    return outer.left <= inner.left && outer.top <= inner.top && outer.right >= inner.right && outer.bottom >= inner.bottom;
}

static uintptr_t childOfClass(const std::vector<DeskWin>& wins, uintptr_t parent, const wchar_t* cls)
{
    for (const DeskWin& w : wins)
    {
        if (w.parent == parent && w.cls == cls) return w.handle;
    }
    return 0;
}

// Recognised from the windows themselves, never from the Windows version.
static Layout classifyLayout(const std::vector<DeskWin>& wins, const RECT& monitor)
{
    // Raised first: a WorkerW left over from before would otherwise look like the classic layout.
    for (const DeskWin& w : wins)
    {
        if (w.parent != 0 || w.cls != L"Progman" || !(w.exStyle & kNoRedirectionBitmap)) continue;
        uintptr_t defView = childOfClass(wins, w.handle, L"SHELLDLL_DefView");
        if (!defView) continue;
        uintptr_t worker = 0;
        for (const DeskWin& c : wins)
        {
            if (c.parent == w.handle && c.cls == L"WorkerW" && contains(c.rect, monitor)) worker = c.handle;
        }
        return {LayoutKind::Raised, w.handle, defView, worker};
    }

    // Classic: the wallpaper WorkerW is the next full-size one below whatever hosts the icons.
    for (size_t i = 0; i < wins.size(); i++)
    {
        const DeskWin& host = wins[i];
        if (host.parent != 0 || (host.cls != L"WorkerW" && host.cls != L"Progman")) continue;
        if (!childOfClass(wins, host.handle, L"SHELLDLL_DefView")) continue;
        for (size_t j = i + 1; j < wins.size(); j++)
        {
            const DeskWin& w = wins[j];
            // Other processes have WorkerW windows too, and Explorer has small helper ones: neither will do.
            if (w.parent != 0 || w.cls != L"WorkerW" || w.pid != host.pid) continue;
            if (!(w.style & WS_VISIBLE) || !contains(w.rect, monitor)) continue;
            if (childOfClass(wins, w.handle, L"SHELLDLL_DefView")) continue;
            return {LayoutKind::Classic, w.handle, 0, 0};
        }
    }
    return {LayoutKind::None, 0, 0, 0};
}

// Whether a window hides what is behind it. Overlays and see-through windows do not.
static bool canCover(const CoverWin& w)
{
    if (w.ours || !w.visible || w.minimized || w.cloaked) return false;
    if (w.cls == L"Progman" || w.cls == L"WorkerW" || w.cls == L"Shell_TrayWnd" || w.cls == L"Shell_SecondaryTrayWnd") return false;
    if (w.exStyle & (WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)) return false;
    if (w.exStyle & WS_EX_LAYERED)
    {
        if (w.perPixelAlpha || w.colorKey || w.alpha < 255) return false;
    }
    return true;
}

static Cover classifyCover(const std::vector<CoverWin>& wins, const RECT& monitor, const RECT& work, bool d3dFullscreen)
{
    if (d3dFullscreen) return Cover::Fullscreen;
    Cover result = Cover::None;
    for (const CoverWin& w : wins)
    {
        if (!canCover(w)) continue;
        if (contains(w.rect, monitor)) return Cover::Fullscreen;
        if (w.zoomed && contains(w.rect, work)) result = Cover::Maximized;
    }
    return result;
}

// A new cover state is reported once it has been seen twice in a row, so window animations do not flicker the player.
struct CoverDebounce
{
    Cover reported;
    Cover last;

    bool update(Cover now)
    {
        bool change = now != reported && now == last;
        last = now;
        if (change) reported = now;
        return change;
    }
};

static uintptr_t parseHwnd(const char* text)
{
    if (!text || !*text) return 0;
    for (const char* p = text; *p; p++)
    {
        if (*p < '0' || *p > '9') return 0;
    }
    return (uintptr_t)std::strtoull(text, nullptr, 10);
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading the real desktop.

static HWND toHwnd(uintptr_t h) { return reinterpret_cast<HWND>(h); }
static uintptr_t toId(HWND h) { return reinterpret_cast<uintptr_t>(h); }

static std::wstring className(HWND hwnd)
{
    wchar_t buf[256] = {0};
    int n = GetClassNameW(hwnd, buf, 256);
    return std::wstring(buf, n > 0 ? n : 0);
}

static bool primaryMonitor(RECT& monitor, RECT& work)
{
    POINT origin = {0, 0};
    MONITORINFO info = {};
    info.cbSize = sizeof(info);
    if (!GetMonitorInfoW(MonitorFromPoint(origin, MONITOR_DEFAULTTOPRIMARY), &info)) return false;
    monitor = info.rcMonitor;
    work = info.rcWork;
    return true;
}

static DeskWin describe(HWND hwnd, HWND parent)
{
    DeskWin w = {};
    w.handle = toId(hwnd);
    w.parent = toId(parent);
    w.cls = className(hwnd);
    GetWindowThreadProcessId(hwnd, &w.pid);
    w.style = (DWORD)GetWindowLongPtrW(hwnd, GWL_STYLE);
    w.exStyle = (DWORD)GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    GetWindowRect(hwnd, &w.rect);
    return w;
}

static void addChildren(std::vector<DeskWin>& wins, HWND parent, int depth)
{
    for (HWND child = GetWindow(parent, GW_CHILD); child && wins.size() < 4000; child = GetWindow(child, GW_HWNDNEXT))
    {
        wins.push_back(describe(child, parent));
        if (depth > 1) addChildren(wins, child, depth - 1);
    }
}

struct DeskScan
{
    std::vector<DeskWin>* wins;
    int depth;
};

static BOOL CALLBACK scanDesktopProc(HWND hwnd, LPARAM param)
{
    DeskScan* scan = reinterpret_cast<DeskScan*>(param);
    std::wstring cls = className(hwnd);
    if (cls == L"Progman" || cls == L"WorkerW")
    {
        scan->wins->push_back(describe(hwnd, nullptr));
        addChildren(*scan->wins, hwnd, scan->depth);
    }
    return TRUE;
}

static std::vector<DeskWin> scanDesktop(int depth)
{
    std::vector<DeskWin> wins;
    DeskScan scan = {&wins, depth};
    EnumWindows(scanDesktopProc, reinterpret_cast<LPARAM>(&scan));
    return wins;
}

struct CoverScan
{
    std::vector<CoverWin> wins;
    HWND ours;
};

static BOOL CALLBACK scanCoverProc(HWND hwnd, LPARAM param)
{
    CoverScan* scan = reinterpret_cast<CoverScan*>(param);
    if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return TRUE; // skip the cost of the rest

    CoverWin w = {};
    w.visible = true;
    w.ours = hwnd == scan->ours;
    w.cls = className(hwnd);
    w.zoomed = IsZoomed(hwnd) != 0;
    w.exStyle = (DWORD)GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    w.alpha = 255;
    if (w.exStyle & WS_EX_LAYERED)
    {
        COLORREF key = 0;
        BYTE alpha = 255;
        DWORD flags = 0;
        if (GetLayeredWindowAttributes(hwnd, &key, &alpha, &flags))
        {
            if (flags & LWA_ALPHA) w.alpha = alpha;
            w.colorKey = (flags & LWA_COLORKEY) != 0;
        }
        else
        {
            w.perPixelAlpha = true;
        }
    }
    DWORD cloaked = 0; // e.g. windows on another virtual desktop
    if (SUCCEEDED(DwmGetWindowAttribute(hwnd, kCloakedAttribute, &cloaked, sizeof(cloaked)))) w.cloaked = cloaked != 0;
    // The frame bounds leave out the invisible resize border that GetWindowRect includes.
    if (FAILED(DwmGetWindowAttribute(hwnd, kFrameBoundsAttribute, &w.rect, sizeof(w.rect)))) GetWindowRect(hwnd, &w.rect);
    scan->wins.push_back(w);
    return TRUE;
}

static Cover readCover(HWND ours)
{
    RECT monitor, work;
    if (!primaryMonitor(monitor, work)) return Cover::None;
    CoverScan scan;
    scan.ours = ours;
    EnumWindows(scanCoverProc, reinterpret_cast<LPARAM>(&scan));
    QUERY_USER_NOTIFICATION_STATE state = QUNS_ACCEPTS_NOTIFICATIONS;
    bool d3d = SUCCEEDED(SHQueryUserNotificationState(&state)) && state == QUNS_RUNNING_D3D_FULL_SCREEN;
    return classifyCover(scan.wins, monitor, work, d3d);
}

// ---------------------------------------------------------------------------------------------------------------------
// Attaching and detaching. The window belongs to another process (the wallpaper process).

struct Attached
{
    HWND hwnd;
    Layout layout;
    LONG_PTR style;   // as they were, to put back when detaching
    LONG_PTR exStyle;
};

static HANDLE gStop; // set when stdin closes

static bool stopRequested(DWORD waitMs) { return WaitForSingleObject(gStop, waitMs) == WAIT_OBJECT_0; }

// Returns false when stdout is gone (nobody listens any more).
static bool emit(const std::string& line)
{
    return std::fputs((line + "\n").c_str(), stdout) >= 0 && std::fflush(stdout) == 0;
}

static void repaintDesktop()
{
    // Explorer does not always repaint where our window was, which would leave its last frame on screen.
    RedrawWindow(nullptr, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW);
}

static void detach(const Attached& a)
{
    if (IsWindow(a.hwnd))
    {
        ShowWindowAsync(a.hwnd, SW_HIDE);
        SetParent(a.hwnd, nullptr);
        SetWindowLongPtrW(a.hwnd, GWL_STYLE, a.style & ~(LONG_PTR)WS_VISIBLE);
        SetWindowLongPtrW(a.hwnd, GWL_EXSTYLE, a.exStyle);
    }
    repaintDesktop();
}

static void makeChildStyle(HWND hwnd)
{
    LONG_PTR style = GetWindowLongPtrW(hwnd, GWL_STYLE);
    style &= ~(LONG_PTR)(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
    SetWindowLongPtrW(hwnd, GWL_STYLE, style | WS_CHILD);
    LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    ex &= ~(LONG_PTR)WS_EX_APPWINDOW;
    // Layered: in the raised layout a child that is not layered is never drawn.
    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | WS_EX_NOACTIVATE | WS_EX_LAYERED);
}

// Puts the window over the primary monitor, in the right place in the z-order, and shows it. Async: a hung owner
// must not block us.
static bool position(const Attached& a, const RECT& monitor)
{
    RECT r = monitor;
    MapWindowPoints(nullptr, toHwnd(a.layout.parent), reinterpret_cast<POINT*>(&r), 2);
    HWND after = a.layout.kind == LayoutKind::Raised ? toHwnd(a.layout.defView) : HWND_TOP;
    return SetWindowPos(a.hwnd, after, r.left, r.top, r.right - r.left, r.bottom - r.top,
                        SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED | SWP_ASYNCWINDOWPOS) != 0;
}

static bool hasParent(const Attached& a) { return GetAncestor(a.hwnd, GA_PARENT) == toHwnd(a.layout.parent); }

static bool isAttached(const Attached& a, const RECT& monitor)
{
    RECT r;
    return hasParent(a) && IsWindowVisible(a.hwnd) && GetWindowRect(a.hwnd, &r) && contains(r, monitor) &&
           (a.layout.kind != LayoutKind::Raised || GetWindow(a.hwnd, GW_HWNDPREV) == toHwnd(a.layout.defView));
}

// One try. The result is checked on the windows themselves; return values alone can claim success.
static bool attachOnce(const Attached& a, const RECT& monitor, DWORD& error)
{
    error = 0;
    auto note = [&error](bool ok) { if (!ok && !error) error = GetLastError(); };

    SetLastError(0);
    makeChildStyle(a.hwnd);
    note(GetLastError() == 0);
    // The caller made the window fully transparent; this is what reveals it, in both layouts. Set before SetParent.
    note(SetLayeredWindowAttributes(a.hwnd, 0, 255, LWA_ALPHA) != 0);
    SetLastError(0);
    HWND old = SetParent(a.hwnd, toHwnd(a.layout.parent));
    note(old != nullptr || GetLastError() == 0);
    note(position(a, monitor));

    // SetWindowPos is asynchronous, so give the owner a moment.
    for (int i = 0; i < 40; i++)
    {
        if (isAttached(a, monitor)) return true;
        if (stopRequested(50)) break;
    }
    return false;
}

static int runAttach(HWND hwnd)
{
    if (!IsWindow(hwnd))
    {
        emit("error there is no window with that handle");
        return 1;
    }

    Attached a = {};
    a.hwnd = hwnd;
    a.style = GetWindowLongPtrW(hwnd, GWL_STYLE);
    a.exStyle = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);

    RECT monitor = {}, work = {};
    bool tried = false; // whether we have changed the window
    DWORD error = 0;
    ULONGLONG start = GetTickCount64();
    for (;;)
    {
        if (primaryMonitor(monitor, work) && !IsHungAppWindow(hwnd))
        {
            a.layout = classifyLayout(scanDesktop(1), monitor);
            // Until it is asked for a wallpaper layer, a raised desktop paints its picture in the icons' own window, which would
            // hide ours although every handle, parent and position looks right.
            if (a.layout.kind == LayoutKind::None || (a.layout.kind == LayoutKind::Raised && !a.layout.worker))
            {
                HWND progman = FindWindowW(L"Progman", nullptr);
                if (progman)
                {
                    DWORD_PTR result = 0;
                    SendMessageTimeoutW(progman, kSpawnWorkerMessage, 0xD, 1, SMTO_NORMAL, 1000, &result);
                    for (int i = 0; i < 40; i++) // Explorer may make it a moment later
                    {
                        a.layout = classifyLayout(scanDesktop(1), monitor);
                        if (a.layout.kind == LayoutKind::Classic || a.layout.worker || stopRequested(50)) break;
                    }
                }
            }
            if (a.layout.kind != LayoutKind::None)
            {
                tried = true;
                if (attachOnce(a, monitor, error)) break;
            }
        }
        if (stopRequested(kTickMs))
        {
            if (tried) detach(a);
            return 0;
        }
        if (!IsWindow(hwnd) || GetTickCount64() - start >= kAttachTimeoutMs)
        {
            if (tried) detach(a); // never leave it visible and half attached
            if (!IsWindow(hwnd)) emit("error the window closed before it could be attached");
            else if (!tried) emit("error the desktop window was not found");
            else emit("error could not put the window behind the desktop icons (Windows error " + std::to_string(error) + ")");
            return 1;
        }
    }

    CoverDebounce cover = {readCover(hwnd), Cover::None};
    cover.last = cover.reported;
    const char* names[] = {"cover none", "cover maximized", "cover fullscreen"};
    bool listening = emit(a.layout.kind == LayoutKind::Raised ? "attached raised" : "attached classic") &&
                     emit(names[(int)cover.reported]);

    for (int tick = 1; listening; tick++)
    {
        if (stopRequested(kTickMs)) break;

        bool gone = !IsWindow(hwnd) || !IsWindow(toHwnd(a.layout.parent)) ||
                    (a.layout.kind == LayoutKind::Raised && !IsWindow(toHwnd(a.layout.defView)));
        if (gone)
        {
            // If the owner died, its window goes about when stdin closes: that is a normal end, not "lost".
            if (stopRequested(kTickMs)) break;
            detach(a);
            emit("lost");
            return 3;
        }

        if (tick % kTicksPerReassert == 0 && primaryMonitor(monitor, work) && !IsHungAppWindow(hwnd))
        {
            RECT r = {};
            GetWindowRect(hwnd, &r);
            bool wrongParent = !hasParent(a) || !(GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CHILD);
            bool wrongOrder = GetWindow(hwnd, GW_HWNDPREV) !=
                              (a.layout.kind == LayoutKind::Raised ? toHwnd(a.layout.defView) : nullptr);
            if (wrongParent)
            {
                makeChildStyle(hwnd);
                SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
                SetParent(hwnd, toHwnd(a.layout.parent));
            }
            if (wrongParent || wrongOrder || !EqualRect(&r, &monitor) || !IsWindowVisible(hwnd)) position(a, monitor);
        }

        if (cover.update(readCover(hwnd))) listening = emit(names[(int)cover.reported]);
    }

    detach(a);
    return listening ? 0 : 1;
}

// Reads stdin until it closes, which is how the owner says stop (or dies).
static DWORD WINAPI watchStdin(LPVOID)
{
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    char buf[256];
    DWORD n = 0;
    while (ReadFile(in, buf, sizeof(buf), &n, nullptr) && n > 0) {}
    SetEvent(gStop);
    // Calls on another process's window wait for it. If its owner is hung, give up rather than stay forever.
    Sleep(5000);
    TerminateProcess(GetCurrentProcess(), 0);
    return 0;
}

static int cmdAttach(const char* arg)
{
    uintptr_t id = parseHwnd(arg);
    if (!id)
    {
        emit("error the window handle must be a decimal number");
        return 1;
    }
    gStop = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    HANDLE thread = gStop ? CreateThread(nullptr, 0, watchStdin, nullptr, 0, nullptr) : nullptr;
    if (!thread)
    {
        emit("error could not start (Windows error " + std::to_string(GetLastError()) + ")");
        return 1;
    }
    CloseHandle(thread);
    return runAttach(toHwnd(id));
}

// ---------------------------------------------------------------------------------------------------------------------
// inspect

static int cmdInspect()
{
    RECT monitor = {}, work = {};
    primaryMonitor(monitor, work);
    std::printf("primary monitor %ld,%ld %ld,%ld  work area %ld,%ld %ld,%ld\n", monitor.left, monitor.top, monitor.right,
                monitor.bottom, work.left, work.top, work.right, work.bottom);

    std::vector<DeskWin> wins = scanDesktop(3);
    Layout layout = classifyLayout(wins, monitor);
    const char* kinds[] = {"none", "classic", "raised"};
    std::printf("layout %s  parent %llu\n", kinds[(int)layout.kind], (unsigned long long)layout.parent);

    for (const DeskWin& w : wins)
    {
        int depth = 0;
        for (uintptr_t p = w.parent; p && depth < 8; depth++)
        {
            uintptr_t next = 0;
            for (const DeskWin& other : wins)
            {
                if (other.handle == p) next = other.parent;
            }
            p = next;
        }
        std::string name; // class names we care about are ASCII
        for (wchar_t c : w.cls) name += (c >= 32 && c < 127) ? (char)c : '?';
        std::printf("%*s%s %llu pid %lu style 0x%08lx ex 0x%08lx rect %ld,%ld %ld,%ld%s\n", depth * 2, "", name.c_str(),
                    (unsigned long long)w.handle, (unsigned long)w.pid, (unsigned long)w.style, (unsigned long)w.exStyle,
                    w.rect.left, w.rect.top, w.rect.right, w.rect.bottom, (w.style & WS_VISIBLE) ? "" : " hidden");
    }
    std::fflush(stdout);
    return 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// self-test

static int gFailures = 0;

static void check(const char* what, bool ok)
{
    if (!ok)
    {
        gFailures++;
        std::printf("FAIL %s\n", what);
    }
}

static DeskWin desk(uintptr_t handle, uintptr_t parent, const wchar_t* cls, RECT rect, DWORD exStyle = 0, DWORD pid = 1)
{
    return {handle, parent, cls, pid, WS_VISIBLE, exStyle, rect};
}

static CoverWin app(RECT rect, bool zoomed = false, DWORD exStyle = 0, const wchar_t* cls = L"App")
{
    return {cls, true, false, false, zoomed, false, false, false, 255, exStyle, rect};
}

static int cmdSelfTest()
{
    const RECT screen = {0, 0, 1920, 1080};
    const RECT work = {0, 0, 1920, 1032};
    const RECT tiny = {0, 0, 136, 39};
    const RECT both = {0, 0, 3840, 1080};

    std::vector<DeskWin> raised = {desk(10, 0, L"Progman", screen, kNoRedirectionBitmap), desk(11, 10, L"SHELLDLL_DefView", screen),
                                   desk(12, 10, L"WorkerW", screen)};
    Layout l = classifyLayout(raised, screen);
    check("raised", l.kind == LayoutKind::Raised && l.parent == 10 && l.defView == 11 && l.worker == 12);
    raised[2] = desk(12, 10, L"WorkerW", tiny);
    check("raised without a wallpaper layer yet", classifyLayout(raised, screen).kind == LayoutKind::Raised && !classifyLayout(raised, screen).worker);
    raised[2] = desk(12, 10, L"WorkerW", screen);

    std::vector<DeskWin> stale = raised;
    stale.insert(stale.begin(), desk(20, 0, L"WorkerW", screen));
    stale.push_back(desk(21, 0, L"WorkerW", screen));
    l = classifyLayout(stale, screen);
    check("stale WorkerW beside raised", l.kind == LayoutKind::Raised && l.parent == 10);

    std::vector<DeskWin> classic = {desk(30, 0, L"WorkerW", both), desk(31, 30, L"SHELLDLL_DefView", both), desk(32, 0, L"WorkerW", both),
                                    desk(33, 0, L"Progman", both)};
    l = classifyLayout(classic, screen);
    check("classic", l.kind == LayoutKind::Classic && l.parent == 32);

    std::vector<DeskWin> helpers = classic;
    helpers.insert(helpers.begin() + 2, desk(34, 0, L"WorkerW", tiny));
    helpers.insert(helpers.begin() + 3, desk(35, 0, L"WorkerW", screen, 0, 99)); // another process
    l = classifyLayout(helpers, screen);
    check("tiny and foreign WorkerW ignored", l.kind == LayoutKind::Classic && l.parent == 32);

    std::vector<DeskWin> inProgman = {desk(40, 0, L"Progman", screen), desk(41, 40, L"SHELLDLL_DefView", screen),
                                      desk(42, 0, L"WorkerW", screen)};
    l = classifyLayout(inProgman, screen);
    check("classic with icons in Progman", l.kind == LayoutKind::Classic && l.parent == 42);

    inProgman[2] = desk(42, 0, L"WorkerW", tiny);
    check("only a tiny WorkerW", classifyLayout(inProgman, screen).kind == LayoutKind::None);
    check("no desktop", classifyLayout({}, screen).kind == LayoutKind::None);

    auto cover = [&](const CoverWin& w) { return classifyCover({w}, screen, work, false); };
    check("nothing open", classifyCover({}, screen, work, false) == Cover::None);
    check("fullscreen", cover(app(screen)) == Cover::Fullscreen);
    check("maximised with taskbar", cover(app(work, true)) == Cover::Maximized);
    check("work area sized but not maximised", cover(app(work)) == Cover::None);
    check("1 px smaller", cover(app({0, 0, 1919, 1080})) == Cover::None);
    check("second monitor", cover(app({1920, 0, 3840, 1080}, true)) == Cover::None);
    check("overlay (click through)", cover(app(screen, false, WS_EX_LAYERED | WS_EX_TRANSPARENT)) == Cover::None);
    check("tool window", cover(app(screen, false, WS_EX_TOOLWINDOW)) == Cover::None);
    check("no-activate window", cover(app(screen, false, WS_EX_NOACTIVATE)) == Cover::None);
    check("taskbar class", cover(app(screen, false, 0, L"Shell_TrayWnd")) == Cover::None);
    check("desktop class", cover(app(screen, false, 0, L"Progman")) == Cover::None);
    CoverWin w = app(screen, false, WS_EX_LAYERED);
    check("opaque layered", cover(w) == Cover::Fullscreen);
    w.alpha = 254;
    check("see-through", cover(w) == Cover::None);
    w = app(screen, false, WS_EX_LAYERED);
    w.colorKey = true;
    check("colour key", cover(w) == Cover::None);
    w = app(screen);
    w.cloaked = true;
    check("cloaked", cover(w) == Cover::None);
    w = app(screen);
    w.minimized = true;
    check("minimised", cover(w) == Cover::None);
    w = app(screen);
    w.visible = false;
    check("invisible", cover(w) == Cover::None);
    w = app(screen);
    w.ours = true;
    check("our own window", cover(w) == Cover::None);
    check("fullscreen beats maximised", classifyCover({app(work, true), app(screen)}, screen, work, false) == Cover::Fullscreen);
    check("Direct3D fullscreen", classifyCover({}, screen, work, true) == Cover::Fullscreen);

    CoverDebounce d = {Cover::None, Cover::None};
    check("first sight is held back", !d.update(Cover::Fullscreen));
    check("second sight reports", d.update(Cover::Fullscreen) && d.reported == Cover::Fullscreen);
    check("no repeat", !d.update(Cover::Fullscreen));
    check("a blink is ignored", !d.update(Cover::None) && !d.update(Cover::Fullscreen) && d.reported == Cover::Fullscreen);

    check("hwnd", parseHwnd("1234") == 1234);
    check("bad hwnd", !parseHwnd("") && !parseHwnd("0x12") && !parseHwnd("-1") && !parseHwnd("12a"));

    std::printf(gFailures ? "self-test failed (%d)\n" : "self-test ok\n", gFailures);
    std::fflush(stdout);
    return gFailures ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------------------------------

static void makeDpiAware()
{
    // Looked up at run time so the exe still starts on older Windows 10.
    typedef BOOL(WINAPI * SetContextFn)(HANDLE);
    FARPROC proc = GetProcAddress(GetModuleHandleW(L"user32.dll"), "SetProcessDpiAwarenessContext");
    SetContextFn set = reinterpret_cast<SetContextFn>(reinterpret_cast<void*>(proc));
    if (!set || !set(reinterpret_cast<HANDLE>(static_cast<INT_PTR>(-4)))) SetProcessDPIAware(); // -4: per monitor v2
}

int main(int argc, char** argv)
{
    makeDpiAware(); // before anything reads a coordinate
    std::string cmd = argc > 1 ? argv[1] : "";
    if (cmd == "attach" && argc == 3) return cmdAttach(argv[2]);
    if (cmd == "inspect" && argc == 2) return cmdInspect();
    if (cmd == "self-test" && argc == 2) return cmdSelfTest();
    std::fprintf(stderr, "usage: rsmps-wallpaper.exe attach <hwnd> | inspect | self-test\n");
    return 1;
}
