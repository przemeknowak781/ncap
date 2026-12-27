// Native macOS QuickTime-compatible H.264 MP4 Encoder from sequential JPEG frames (30 fps, faststart)
#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>

static CVPixelBufferRef pixelBufferFromCGImage(CGImageRef image, int width, int height, CVPixelBufferPoolRef pool) {
  CVPixelBufferRef pxbuffer = NULL;
  CVReturn status = CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &pxbuffer);
  if (status != kCVReturnSuccess || pxbuffer == NULL) return NULL;

  CVPixelBufferLockBaseAddress(pxbuffer, 0);
  void *pxdata = CVPixelBufferGetBaseAddress(pxbuffer);
  CGColorSpaceRef rgbColorSpace = CGColorSpaceCreateDeviceRGB();
  CGContextRef context = CGBitmapContextCreate(
      pxdata, width, height, 8, CVPixelBufferGetBytesPerRow(pxbuffer),
      rgbColorSpace, kCGImageAlphaNoneSkipFirst | kCGBitmapByteOrder32Little);
  CGContextDrawImage(context, CGRectMake(0, 0, width, height), image);
  CGColorSpaceRelease(rgbColorSpace);
  CGContextRelease(context);
  CVPixelBufferUnlockBaseAddress(pxbuffer, 0);
  return pxbuffer;
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    if (argc < 4) {
      fprintf(stderr, "Usage: frames_to_mp4 <frames_dir> <out.mp4> <fps>\n");
      return 1;
    }
    NSString *framesDir = [NSString stringWithUTF8String:argv[1]];
    NSString *outPath = [NSString stringWithUTF8String:argv[2]];
    int fps = atoi(argv[3]);
    if (fps <= 0) fps = 30;

    NSFileManager *fm = [NSFileManager defaultManager];
    NSArray<NSString *> *allFiles = [[fm contentsOfDirectoryAtPath:framesDir error:nil]
        sortedArrayUsingSelector:@selector(compare:)];
    NSMutableArray<NSString *> *jpegs = [NSMutableArray array];
    for (NSString *f in allFiles) {
      if ([f hasSuffix:@".jpg"] || [f hasSuffix:@".png"]) {
        [jpegs addObject:[framesDir stringByAppendingPathComponent:f]];
      }
    }
    if (jpegs.count == 0) {
      fprintf(stderr, "No frames found in %s\n", [framesDir UTF8String]);
      return 2;
    }

    NSImage *firstImg = [[NSImage alloc] initWithContentsOfFile:jpegs[0]];
    CGImageRef firstCG = [firstImg CGImageForProposedRect:NULL context:NULL hints:nil];
    int width = (int)CGImageGetWidth(firstCG);
    int height = (int)CGImageGetHeight(firstCG);

    [fm removeItemAtPath:outPath error:nil];
    NSError *err = nil;
    AVAssetWriter *writer = [[AVAssetWriter alloc] initWithURL:[NSURL fileURLWithPath:outPath]
                                                      fileType:AVFileTypeMPEG4
                                                         error:&err];
    if (err || !writer) {
      fprintf(stderr, "AVAssetWriter init error: %s\n", [[err localizedDescription] UTF8String]);
      return 3;
    }
    writer.shouldOptimizeForNetworkUse = YES;

    NSDictionary *videoSettings = @{
      AVVideoCodecKey : AVVideoCodecTypeH264,
      AVVideoWidthKey : @(width),
      AVVideoHeightKey : @(height),
      AVVideoCompressionPropertiesKey : @{
        AVVideoAverageBitRateKey : @(22000000),
        AVVideoProfileLevelKey : AVVideoProfileLevelH264HighAutoLevel,
        AVVideoMaxKeyFrameIntervalKey : @(fps),
      }
    };
    AVAssetWriterInput *input = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo
                                                                   outputSettings:videoSettings];
    input.expectsMediaDataInRealTime = NO;

    NSDictionary *bufAttrs = @{
      (NSString *)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_32BGRA),
      (NSString *)kCVPixelBufferWidthKey : @(width),
      (NSString *)kCVPixelBufferHeightKey : @(height),
    };
    AVAssetWriterInputPixelBufferAdaptor *adaptor =
        [AVAssetWriterInputPixelBufferAdaptor assetWriterInputPixelBufferAdaptorWithAssetWriterInput:input
                                                                         sourcePixelBufferAttributes:bufAttrs];
    [writer addInput:input];
    [writer startWriting];
    [writer startSessionAtSourceTime:kCMTimeZero];

    for (NSUInteger i = 0; i < jpegs.count; i++) {
      @autoreleasepool {
        while (!input.readyForMoreMediaData) { if (writer.status == AVAssetWriterStatusFailed) { NSLog(@"%@", writer.error); return 5; }
          usleep(2000);
        }
        NSData *imgData = [NSData dataWithContentsOfFile:jpegs[i]];
        CGImageSourceRef src = CGImageSourceCreateWithData((__bridge CFDataRef)imgData, NULL);
        if (!src) continue;
        CGImageRef cg = CGImageSourceCreateImageAtIndex(src, 0, NULL);
        CFRelease(src);
        if (!cg) continue;

        CVPixelBufferRef pbuf = pixelBufferFromCGImage(cg, width, height, adaptor.pixelBufferPool);
        CGImageRelease(cg);
        if (pbuf) {
          CMTime pts = CMTimeMake((int64_t)i, fps);
          if (![adaptor appendPixelBuffer:pbuf withPresentationTime:pts]) { NSLog(@"%@", writer.error); return 6; }
          CVPixelBufferRelease(pbuf);
        }
      }
    }

    [input markAsFinished];
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    [writer finishWritingWithCompletionHandler:^{
      dispatch_semaphore_signal(sem);
    }];
    dispatch_semaphore_wait(sem, DISPATCH_TIME_FOREVER);

    if (writer.status != AVAssetWriterStatusCompleted) {
      fprintf(stderr, "Write failed: %s\n", [[writer.error localizedDescription] UTF8String]);
      return 4;
    }
    printf("ENCODED_OK: %lu frames (%dx%d @ %dfps) -> %s\n",
           (unsigned long)jpegs.count, width, height, fps, [outPath UTF8String]);
  }
  return 0;
}
