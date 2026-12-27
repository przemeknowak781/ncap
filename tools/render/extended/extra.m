#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>
static NSURL *path(NSString *s) {return [NSURL fileURLWithPath:s];}
int main(int argc, const char** argv) {
 @autoreleasepool {
 NSURL *dest=path(@"../../outputs/NCAP-Nowe-proby.mp4");
 NSError *err=nil;
 if(argc==1){
 AVMutableComposition *film=[AVMutableComposition composition];
 for(NSString *type in @[AVMediaTypeVideo,AVMediaTypeAudio]){
 AVURLAsset *a=[AVURLAsset URLAssetWithURL:path([type isEqual:AVMediaTypeVideo]?@"extra.mp4":@"extra.m4a") options:@{AVURLAssetPreferPreciseDurationAndTimingKey:@YES}];
 AVAssetTrack *track=[a tracksWithMediaType:type].firstObject;
 AVMutableCompositionTrack *t=[film addMutableTrackWithMediaType:type preferredTrackID:kCMPersistentTrackID_Invalid];
 if(![t insertTimeRange:CMTimeRangeMake(kCMTimeZero,CMTimeMake(816,30)) ofTrack:track atTime:kCMTimeZero error:&err]){NSLog(@"%@",err);return 1;}
 }
 AVAssetExportSession *s=[[AVAssetExportSession alloc] initWithAsset:film presetName:AVAssetExportPresetPassthrough];
 s.outputURL=dest;s.outputFileType=AVFileTypeMPEG4;s.shouldOptimizeForNetworkUse=YES;
 AVMutableMetadataItem *item=[AVMutableMetadataItem metadataItem];
 item.identifier=AVMetadataCommonIdentifierDescription;
 item.value=@"Kinetic Impact | Etap 7. BMW M3 by WARENTERTAINMENT™ (https://sketchfab.com/3d-models/bmw-m3-57e9c5fb413b4f73b7f1a1cd57728354), CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ • Adapted for simulation, PBR and soft-body deformation.";
 s.metadata=@[item];
 dispatch_semaphore_t sem=dispatch_semaphore_create(0);
 [s exportAsynchronouslyWithCompletionHandler:^{dispatch_semaphore_signal(sem);}];
 dispatch_semaphore_wait(sem,DISPATCH_TIME_FOREVER);
 if(s.status!=AVAssetExportSessionStatusCompleted){NSLog(@"%@",s.error);return 2;}
 }
 AVURLAsset *r=[AVURLAsset URLAssetWithURL:dest options:nil];
 printf("duration %.5f\n",CMTimeGetSeconds(r.duration));
 if(r.tracks.count!=2)return 3;
 for(AVAssetTrack *t in r.tracks){
 BOOL video=[t.mediaType isEqual:AVMediaTypeVideo];
 AVAssetReader *reader=[[AVAssetReader alloc]initWithAsset:r error:&err];
 NSDictionary *settings=video ? @{(NSString*)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)} : @{AVFormatIDKey:@(kAudioFormatLinearPCM),AVLinearPCMBitDepthKey:@16,AVLinearPCMIsFloatKey:@NO,AVLinearPCMIsNonInterleaved:@NO};
 AVAssetReaderTrackOutput *o=[[AVAssetReaderTrackOutput alloc]initWithTrack:t outputSettings:settings];
 o.alwaysCopiesSampleData=NO;
 [reader addOutput:o];[reader startReading];
 int count=0;double last=-1; double power=0;
 while(1){@autoreleasepool{
 CMSampleBufferRef b=[o copyNextSampleBuffer];if(!b)break;
 double now=CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(b));
 if(now<last){NSLog(@"order");return 4;}
 if(video){
 if(fabs(now-count/30.0)>.001)return 5;
 if(count==0||count==96||count==912||count==1030||count==1068||count==1184||count==1357||count==1418||count==1548||count==1615){
 CVPixelBufferRef pix=CMSampleBufferGetImageBuffer(b);
 CIImage *im=[CIImage imageWithCVPixelBuffer:pix];
 im=[im imageByApplyingTransform:CGAffineTransformMakeScale(.4,.4)];
 CIContext *c=[CIContext contextWithOptions:nil];
 CGColorSpaceRef srgb=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
 [c writeJPEGRepresentationOfImage:im toURL:path([NSString stringWithFormat:@"decoded%d.jpg",count]) colorSpace:srgb options:@{} error:&err];
 CGColorSpaceRelease(srgb);
 }
 }else{
 CMBlockBufferRef buf=CMSampleBufferGetDataBuffer(b);
 size_t len; char *ptr;
 if(CMBlockBufferGetDataPointer(buf,0,&len,NULL,&ptr)==0){
 int16_t *p=(int16_t*)ptr;
 for(int k=0;k<len/2;k++)power+=pow(p[k]/32768.,2);
 }
 }
 count+=CMSampleBufferGetNumSamples(b);last=now;CFRelease(b);
 }}
 printf("%s %d samples %g x %g %g fps, last pts %f, RMS %.3f\n",t.mediaType.UTF8String,count,t.naturalSize.width,t.naturalSize.height,t.nominalFrameRate,last,sqrt(power/(2*count)));
 if(reader.status!=AVAssetReaderStatusCompleted|| (video?count!=816:count<1305600||power<1)){NSLog(@"%@",reader.error);return 6;}
 }
 return 0;
 }}
