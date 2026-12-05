// rsmps-camera.exe: the Windows side of the RSMPS virtual camera ("RSMPS Camera").
// A thin command line wrapper around softcam (MIT, https://github.com/tshino/softcam), built by build.ps1 next to
// rsmps-camera.dll (softcam.dll renamed, with our own name and CLSID patched in).
//
//   rsmps-camera.exe status                      prints "registered" or "not-registered", exit 0 (no admin needed)
//   rsmps-camera.exe register                    registers rsmps-camera.dll next to this exe (admin); exit 0 on success
//   rsmps-camera.exe unregister                  removes the registration (admin); exit 0 on success
//   rsmps-camera.exe send <width> <height> <fps> creates the camera, prints "ready\n", then reads raw RGBA frames
//                                                (width*height*4 bytes, top-down rows) from stdin until EOF
//
// Exit codes: 0 ok, 1 error (message on stderr), 2 the camera could not be created (send).

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <fcntl.h>
#include <io.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

// Must match CLSID_DShowSoftcam as patched by build.ps1: {25EDEB07-E0D1-47AC-B442-16CF243B4BAF}
static const wchar_t* kClsidKey = L"SOFTWARE\\Classes\\CLSID\\{25EDEB07-E0D1-47AC-B442-16CF243B4BAF}\\InprocServer32";

static const char* kDllName = "rsmps-camera.dll";

// softcam sender API (softcam.h), loaded from the dll by name so the exe does not depend on an import library.
typedef void* (__cdecl* CreateCameraFn)(int width, int height, float framerate);
typedef void (__cdecl* DeleteCameraFn)(void* camera);
typedef void (__cdecl* SendFrameFn)(void* camera, const void* image_bits);
typedef HRESULT(STDAPICALLTYPE* RegFn)();

static std::string dllPath()
{
    char buf[MAX_PATH * 4];
    DWORD n = GetModuleFileNameA(nullptr, buf, (DWORD)sizeof(buf));
    std::string p(buf, n);
    size_t slash = p.find_last_of("\\/");
    return (slash == std::string::npos ? std::string() : p.substr(0, slash + 1)) + kDllName;
}

static HMODULE loadDll()
{
    std::string path = dllPath();
    HMODULE h = LoadLibraryA(path.c_str());
    if (!h)
    {
        std::fprintf(stderr, "cannot load %s (error %lu)\n", path.c_str(), GetLastError());
    }
    return h;
}

static int cmdStatus()
{
    bool ok = false;
    HKEY key = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, kClsidKey, 0, KEY_READ | KEY_WOW64_64KEY, &key) == ERROR_SUCCESS)
    {
        wchar_t value[MAX_PATH * 4] = {0};
        DWORD type = 0, size = (DWORD)(sizeof(value) - sizeof(wchar_t));
        if (RegQueryValueExW(key, nullptr, nullptr, &type, (LPBYTE)value, &size) == ERROR_SUCCESS &&
            (type == REG_SZ || type == REG_EXPAND_SZ))
        {
            wchar_t expanded[MAX_PATH * 4] = {0};
            const wchar_t* path = value;
            if (type == REG_EXPAND_SZ && ExpandEnvironmentStringsW(value, expanded, (DWORD)(sizeof(expanded) / sizeof(wchar_t))) > 0)
            {
                path = expanded;
            }
            DWORD attr = GetFileAttributesW(path);
            ok = attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY);
        }
        RegCloseKey(key);
    }
    std::fputs(ok ? "registered\n" : "not-registered\n", stdout);
    std::fflush(stdout);
    return 0;
}

static int cmdRegister(bool doRegister)
{
    HMODULE h = loadDll();
    if (!h) return 1;
    RegFn fn = (RegFn)GetProcAddress(h, doRegister ? "DllRegisterServer" : "DllUnregisterServer");
    if (!fn)
    {
        std::fprintf(stderr, "%s has no %s\n", kDllName, doRegister ? "DllRegisterServer" : "DllUnregisterServer");
        return 1;
    }
    HRESULT hr = fn();
    if (FAILED(hr))
    {
        std::fprintf(stderr, "%s failed (0x%08lx)%s\n", doRegister ? "register" : "unregister", (unsigned long)hr,
                     (hr == E_ACCESSDENIED || hr == HRESULT_FROM_WIN32(ERROR_ACCESS_DENIED)) ? ": administrator rights are needed" : "");
        return 1;
    }
    return 0;
}

static bool readAll(FILE* f, unsigned char* dst, size_t n)
{
    size_t got = 0;
    while (got < n)
    {
        size_t r = std::fread(dst + got, 1, n - got, f);
        if (r == 0) return false; // EOF or error
        got += r;
    }
    return true;
}

static int cmdSend(int argc, char** argv)
{
    if (argc != 5)
    {
        std::fprintf(stderr, "usage: rsmps-camera.exe send <width> <height> <fps>\n");
        return 1;
    }
    int width = std::atoi(argv[2]);
    int height = std::atoi(argv[3]);
    float fps = (float)std::atof(argv[4]);
    if (width <= 0 || height <= 0 || width % 4 != 0 || fps < 0.0f || width > 16384 || height > 16384)
    {
        std::fprintf(stderr, "invalid size or fps: width must be a positive multiple of 4, height positive, fps >= 0\n");
        return 1;
    }

    HMODULE h = loadDll();
    if (!h) return 2;
    CreateCameraFn create = (CreateCameraFn)GetProcAddress(h, "scCreateCamera");
    DeleteCameraFn del = (DeleteCameraFn)GetProcAddress(h, "scDeleteCamera");
    SendFrameFn send = (SendFrameFn)GetProcAddress(h, "scSendFrame");
    if (!create || !del || !send)
    {
        std::fprintf(stderr, "%s does not export the softcam sender functions\n", kDllName);
        return 2;
    }
    void* cam = create(width, height, fps);
    if (!cam)
    {
        std::fprintf(stderr, "cannot create the camera (another program may already be using it)\n");
        return 2;
    }

    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
    std::setvbuf(stdin, nullptr, _IOFBF, 1 << 20);
    std::fputs("ready\n", stdout);
    std::fflush(stdout);

    const size_t pixels = (size_t)width * (size_t)height;
    std::vector<unsigned char> rgba(pixels * 4);
    std::vector<unsigned char> bgr(pixels * 3);
    while (readAll(stdin, rgba.data(), rgba.size()))
    {
        // softcam takes 24-bit BGR, rows top-down (it flips for DirectShow itself); the input is RGBA, top-down.
        const unsigned char* s = rgba.data();
        unsigned char* d = bgr.data();
        for (size_t i = 0; i < pixels; i++, s += 4, d += 3)
        {
            d[0] = s[2];
            d[1] = s[1];
            d[2] = s[0];
        }
        send(cam, bgr.data());
    }
    del(cam);
    return 0;
}

int main(int argc, char** argv)
{
    if (argc < 2)
    {
        std::fprintf(stderr, "usage: rsmps-camera.exe status | register | unregister | send <width> <height> <fps>\n");
        return 1;
    }
    std::string cmd = argv[1];
    if (cmd == "status") { _setmode(_fileno(stdout), _O_BINARY); return cmdStatus(); }
    if (cmd == "register") return cmdRegister(true);
    if (cmd == "unregister") return cmdRegister(false);
    if (cmd == "send") return cmdSend(argc, argv);
    std::fprintf(stderr, "unknown command: %s\n", cmd.c_str());
    return 1;
}
