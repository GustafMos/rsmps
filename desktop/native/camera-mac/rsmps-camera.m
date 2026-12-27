// rsmps-camera (macOS): sends pictures into OBS's virtual camera while OBS itself is closed.
//
// A camera of our own would need a paid Apple developer account. OBS (30 or newer) ships a signed camera extension; once the
// user has switched it on, its device has a "sink" stream that any program may write frames to. This talks to it through Apple's
// public CoreMediaIO API. It contains no OBS code. The protocol to the app is the Windows helper's:
//
//   rsmps-camera status                   prints "ready" or "no-device"
//   rsmps-camera send <w> <h> <fps>       prints "ready", then reads w*h*4 RGBA frames from stdin until it closes
//
// The extension declares 1920x1080 BGRA, so every picture is scaled into that (black bars keep its shape).

#import <Accelerate/Accelerate.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreMediaIO/CoreMediaIO.h>
#import <CoreVideo/CoreVideo.h>
#import <Foundation/Foundation.h>
#include <signal.h>
#include <time.h>
#include <unistd.h>

static NSString *const kDeviceUID = @"7626645E-4425-469E-9D8B-97E0FA59AC75";
enum { OUT_W = 1920, OUT_H = 1080 };

static volatile sig_atomic_t stopping = 0;
static void onSignal(int sig) { (void)sig; stopping = 1; }

static CMIOObjectPropertyAddress address(CMIOObjectPropertySelector selector) {
  return (CMIOObjectPropertyAddress){selector, kCMIOObjectPropertyScopeGlobal, kCMIOObjectPropertyElementMain};
}

/** The ids held by a list property (devices of the system, streams of a device). */
static NSData *objectList(CMIOObjectID object, CMIOObjectPropertySelector selector) {
  CMIOObjectPropertyAddress a = address(selector);
  UInt32 size = 0, used = 0;
  if (CMIOObjectGetPropertyDataSize(object, &a, 0, NULL, &size) != noErr || size == 0) return nil;
  NSMutableData *data = [NSMutableData dataWithLength:size];
  if (CMIOObjectGetPropertyData(object, &a, 0, NULL, size, &used, data.mutableBytes) != noErr) return nil;
  data.length = used;
  return data;
}

static CMIOObjectID findDevice(void) {
  NSData *list = objectList(kCMIOObjectSystemObject, kCMIOHardwarePropertyDevices);
  const CMIOObjectID *ids = list.bytes;
  for (NSUInteger i = 0; i < list.length / sizeof(CMIOObjectID); i++) {
    CMIOObjectPropertyAddress a = address(kCMIODevicePropertyDeviceUID);
    CFStringRef uid = NULL;
    UInt32 used = 0;
    if (CMIOObjectGetPropertyData(ids[i], &a, 0, NULL, sizeof(uid), &used, &uid) != noErr || !uid) continue;
    BOOL match = [(__bridge NSString *)uid caseInsensitiveCompare:kDeviceUID] == NSOrderedSame;
    CFRelease(uid);
    if (match) return ids[i];
  }
  return 0;
}

static void queueChanged(CMIOStreamID stream, void *token, void *refcon) { (void)stream; (void)token; (void)refcon; }

static BOOL readAll(uint8_t *into, size_t length) {
  size_t got = 0;
  while (got < length && !stopping) {
    ssize_t n = read(STDIN_FILENO, into + got, length - got);
    if (n <= 0) return NO;
    got += (size_t)n;
  }
  return got == length;
}

static int fail(const char *why) {
  fprintf(stderr, "%s\n", why);
  return 1;
}

static int sendFrames(int width, int height, int fps) {
  CMIOObjectID device = findDevice();
  if (!device) return fail("The OBS camera is not switched on yet.");
  NSData *streams = objectList(device, kCMIODevicePropertyStreams);
  // The extension adds its output first and the sink we write to second.
  if (streams.length < 2 * sizeof(CMIOStreamID)) return fail("This version of OBS has no camera input. Update OBS.");
  CMIOStreamID sink = ((const CMIOStreamID *)streams.bytes)[1];

  CMSimpleQueueRef queue = NULL;
  if (CMIOStreamCopyBufferQueue(sink, queueChanged, NULL, &queue) != noErr || !queue) return fail("The camera did not accept a connection.");

  NSDictionary *attributes = @{
    (id)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_32BGRA),
    (id)kCVPixelBufferWidthKey : @(OUT_W),
    (id)kCVPixelBufferHeightKey : @(OUT_H),
    (id)kCVPixelBufferIOSurfacePropertiesKey : @{}
  };
  CVPixelBufferPoolRef pool = NULL;
  CMVideoFormatDescriptionRef format = NULL;
  if (CVPixelBufferPoolCreate(kCFAllocatorDefault, NULL, (__bridge CFDictionaryRef)attributes, &pool) != kCVReturnSuccess ||
      CMVideoFormatDescriptionCreate(kCFAllocatorDefault, kCVPixelFormatType_32BGRA, OUT_W, OUT_H, NULL, &format) != noErr)
    return fail("The picture buffers could not be made.");
  if (CMIODeviceStartStream(device, sink) != noErr) return fail("The camera could not be started. Is OBS itself using it? Quit OBS and try again.");

  // The picture's place inside the 1920x1080 camera frame.
  double k = MIN((double)OUT_W / width, (double)OUT_H / height);
  int w = (int)(width * k + 0.5), h = (int)(height * k + 0.5);
  int x = (OUT_W - w) / 2, y = (OUT_H - h) / 2;

  size_t bytes = (size_t)width * height * 4;
  uint8_t *rgba = malloc(bytes);
  if (!rgba) return fail("Out of memory.");
  printf("ready\n");
  fflush(stdout);

  while (!stopping && readAll(rgba, bytes)) {
    @autoreleasepool {
      // The camera has not taken the earlier pictures yet: drop this one.
      if (CMSimpleQueueGetCount(queue) >= CMSimpleQueueGetCapacity(queue)) continue;
      CVPixelBufferRef pixels = NULL;
      if (CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &pixels) != kCVReturnSuccess) continue;
      CVPixelBufferLockBaseAddress(pixels, 0);
      uint8_t *base = CVPixelBufferGetBaseAddress(pixels);
      size_t row = CVPixelBufferGetBytesPerRow(pixels);
      memset(base, 0, row * OUT_H);
      vImage_Buffer in = {rgba, (vImagePixelCount)height, (vImagePixelCount)width, (size_t)width * 4};
      vImage_Buffer out = {base + (size_t)y * row + (size_t)x * 4, (vImagePixelCount)h, (vImagePixelCount)w, row};
      // Scale (the channel order does not matter here), then swap red and blue in place: RGBA to BGRA.
      vImageScale_ARGB8888(&in, &out, NULL, kvImageNoFlags);
      const uint8_t toBGRA[4] = {2, 1, 0, 3};
      vImagePermuteChannels_ARGB8888(&out, &out, toBGRA, kvImageNoFlags);
      CVPixelBufferUnlockBaseAddress(pixels, 0);

      CMSampleTimingInfo timing = {CMTimeMake(1, fps), CMTimeMake((int64_t)clock_gettime_nsec_np(CLOCK_UPTIME_RAW), 1000000000), kCMTimeInvalid};
      CMSampleBufferRef sample = NULL;
      OSStatus made = CMSampleBufferCreateForImageBuffer(kCFAllocatorDefault, pixels, true, NULL, NULL, format, &timing, &sample);
      // The queue takes over the sample; the camera releases it.
      if (made == noErr && CMSimpleQueueEnqueue(queue, sample) != noErr) CFRelease(sample);
      CVPixelBufferRelease(pixels);
    }
  }

  CMIODeviceStopStream(device, sink);
  free(rgba);
  CFRelease(format);
  CVPixelBufferPoolRelease(pool);
  return 0;
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    signal(SIGTERM, onSignal);
    signal(SIGINT, onSignal);
    signal(SIGPIPE, SIG_IGN);
    if (argc == 2 && strcmp(argv[1], "status") == 0) {
      printf("%s\n", findDevice() ? "ready" : "no-device");
      return 0;
    }
    if (argc == 5 && strcmp(argv[1], "send") == 0) {
      int width = atoi(argv[2]), height = atoi(argv[3]), fps = atoi(argv[4]);
      if (width < 16 || width > 4096 || height < 16 || height > 4096 || fps < 1 || fps > 120) return fail("Bad size.");
      return sendFrames(width, height, fps);
    }
    return fail("usage: rsmps-camera status | send <width> <height> <fps>");
  }
}
