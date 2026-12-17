import { ParticleTree } from './particles.js?v=6';
import { classifyHand, classifyPinch, GestureLatch } from './gesture.js?v=6';

const $=id=>document.getElementById(id);
const status=$('status'),cameraButton=$('camera'),burstButton=$('burst'),video=$('camera-video'),panel=$('camera-panel'),handState=$('hand-state'),photoCard=$('photo-card');
const photoFaces=photoCard.querySelectorAll('.photo-face'); // [0]=正面 [1]=背面
let flipTimer=0;
const tree=new ParticleTree($('tree'),{onError(){ $('render-error').hidden=false; burstButton.disabled=true;cameraButton.disabled=true; }});
window.__tree=tree; // 调试/无头验证句柄：可直接读写 handTurn 驱动转向
let scattered=false,cameraActive=false,starting=false,stream=null,landmarker=null,cameraGeneration=0,inferenceFrame=0,lastVideo=-1,lastDetect=0,lastSeen=0,pausedByVisibility=false,missFrames=0;
const MISS_LIMIT=5; // 连续漏检超过 5 帧（约 375ms）才判定手真正离开，容忍偶发抖动/漏检
let photoMode=null; // null | 'front' | 'back'
const latch=new GestureLatch();

function setBurst(value,source='touch'){
  scattered=value;tree.setBurst(value);
  const label=value?'让星光成树':'让星光散开';
  burstButton.setAttribute('aria-pressed',String(value));
  burstButton.setAttribute('aria-label',label);burstButton.title=label;
  if(source==='touch')status.textContent=value?'星光已散开，再点一次让它回到你身边。':'星光回到你身边，点一下可以再散开。';
}
burstButton.addEventListener('click',()=>setBurst(!scattered));
document.addEventListener('keydown',event=>{if(event.code==='Space'&&!['BUTTON','INPUT','SUMMARY','A'].includes(document.activeElement?.tagName)){event.preventDefault();setBurst(!scattered);}});

// —— 捏合照片模式：粒子聚成圆照 → 翻面 → 张开手回到粒子 ——
function showFace(mode){const back=mode==='back';photoFaces[0].classList.toggle('active',!back);photoFaces[1].classList.toggle('active',back);}
function enterPhoto(){
  if(photoMode)return;
  photoMode='front';clearTimeout(flipTimer);photoCard.classList.remove('flipping');showFace('front');photoCard.classList.add('show');
  tree.setCollect(true);
  status.textContent='星光聚成一张照片。拇指碰中指翻到背面，张开手让它们回到星尘。';
  handState.textContent='照片 · 正面';
}
function flipPhoto(){
  if(!photoMode)return;
  photoMode=photoMode==='front'?'back':'front';
  const mode=photoMode;
  // 2D 压扁动画：中点（约 260ms）切换 visible 面，视觉上像翻到背面
  photoCard.classList.remove('flipping');void photoCard.offsetWidth;photoCard.classList.add('flipping');
  clearTimeout(flipTimer);flipTimer=setTimeout(()=>{showFace(mode);},260);
  status.textContent=mode==='back'?'照片翻到了背面。':'照片翻回正面。';
  handState.textContent=mode==='back'?'照片 · 背面':'照片 · 正面';
}
function exitPhoto(){
  if(!photoMode)return;
  photoMode=null;clearTimeout(flipTimer);photoCard.classList.remove('show','flipping','flipped');showFace('front');tree.setCollect(false);
  if(scattered)setBurst(false,'gesture');
  status.textContent='星光回到你身边。张开手掌，再许一个愿。';
}
window.__photo={enter:enterPhoto,flip:flipPhoto,exit:exitPhoto,get mode(){return photoMode;}};

async function createTracker(){
  if(landmarker)return landmarker;
  const {FilesetResolver,HandLandmarker}=await import('./vendor/vision_bundle.mjs');
  const files=await FilesetResolver.forVisionTasks(new URL('./vendor',import.meta.url).href);
  // 识别灵敏度：降低三个置信度阈值，让远处/弱光/快速移动的手也能稳定识别。
  // 检测阈值 .5、存在阈值 .5、跟踪阈值 .45（跟踪一旦锁定就更容易保持）。
  const options={baseOptions:{modelAssetPath:new URL('./vendor/hand_landmarker.task',import.meta.url).href,delegate:'GPU'},runningMode:'VIDEO',numHands:1,minHandDetectionConfidence:.5,minHandPresenceConfidence:.5,minTrackingConfidence:.45};
  try{return await HandLandmarker.createFromOptions(files,options);}
  catch{options.baseOptions.delegate='CPU';return await HandLandmarker.createFromOptions(files,options);}
}

function setCameraButton(active,pending=false,error=false){
  cameraButton.setAttribute('aria-pressed',String(active));
  cameraButton.dataset.error=String(error&&!active);
  const label=active?'关闭手势':pending?'取消启用':'启用手势';
  cameraButton.setAttribute('aria-label',label);cameraButton.title=active?'关闭手势':'启用手势';
}
function stopCamera(message='手势已关闭。仍可点击星光图标让树散开。'){
  cameraGeneration++;cameraActive=false;starting=false;cancelAnimationFrame(inferenceFrame);inferenceFrame=0;
  stream?.getTracks().forEach(track=>track.stop());stream=null;video.pause();video.srcObject=null;
  panel.hidden=true;cameraButton.disabled=false;setCameraButton(false);
  exitPhoto();latch.reset();tree.handTurn=0;status.textContent=message;lastVideo=-1;lastDetect=0;missFrames=0;
}
async function startCamera(){
  if(cameraActive||starting)return;
  if(!isSecureContext||!navigator.mediaDevices?.getUserMedia){
    status.textContent='摄像头需要 HTTPS 链接，请在 Safari 或 Chrome 中打开线上网页。';setCameraButton(false,false,true);return;
  }
  const generation=++cameraGeneration;starting=true;cameraButton.disabled=false;setCameraButton(false,true);
  status.textContent='请允许使用摄像头。画面只在本机处理。';
  let requestedStream;
  try{
    // 640×480 让手部关键点更清晰，识别更稳；ideal 是软约束，设备会自动权衡性能。
    requestedStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:24,max:30}}});
    if(generation!==cameraGeneration){requestedStream.getTracks().forEach(t=>t.stop());return;}
    stream=requestedStream;video.srcObject=stream;await video.play();
    panel.hidden=false;status.textContent='正在准备手势识别，首次启动需要几秒钟。';
    const tracker=await createTracker();
    if(generation!==cameraGeneration){if(tracker!==landmarker)tracker.close();return;}
    landmarker=tracker;cameraActive=true;starting=false;lastSeen=performance.now();latch.reset();missFrames=0;
    stream.getVideoTracks()[0].addEventListener('ended',()=>{if(cameraActive)stopCamera('摄像头连接已结束，请重新启用手势。');},{once:true});
    cameraButton.disabled=false;setCameraButton(true);
    status.textContent='张开手掌散成星尘，握拳成树。拇指碰食指把星光聚成照片，拇指碰中指翻面，张开手回到星尘。';
    inferenceFrame=requestAnimationFrame(trackHand);
  }catch(error){
    if(generation!==cameraGeneration)return;
    console.error('Camera startup:',error);
    let message='手势识别未能启动，请检查网络后重试；仍可点击星光图标体验。';
    if(error.name==='NotAllowedError'||error.name==='SecurityError')message='未获得摄像头权限。请在浏览器设置中允许访问相机，再点手掌图标。';
    else if(error.name==='NotFoundError')message='没有找到摄像头。仍可点击星光图标体验。';
    else if(error.name==='NotReadableError')message='相机正被其他应用占用，请关闭占用相机的应用后重试。';
    stopCamera(message);setCameraButton(false,false,true);
  }
}
cameraButton.addEventListener('click',()=>{
  if(cameraActive||starting){pausedByVisibility=false;stopCamera();return;}
  startCamera();
});

const overlay=$('hand-overlay'),ctx=overlay.getContext('2d');
const connections=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
function drawHand(lm){
  if(video.videoWidth&&overlay.width!==video.videoWidth){overlay.width=video.videoWidth;overlay.height=video.videoHeight;}
  ctx.clearRect(0,0,overlay.width,overlay.height);if(!lm)return;
  ctx.strokeStyle='#d4eef8';ctx.fillStyle='#fff';ctx.lineWidth=1.5;
  ctx.beginPath();for(const [a,b] of connections){ctx.moveTo(lm[a].x*overlay.width,lm[a].y*overlay.height);ctx.lineTo(lm[b].x*overlay.width,lm[b].y*overlay.height);}ctx.stroke();
  for(const p of lm){ctx.beginPath();ctx.arc(p.x*overlay.width,p.y*overlay.height,2.5,0,Math.PI*2);ctx.fill();}
}
function trackHand(now){
  if(!cameraActive)return;
  if(video.readyState>=2&&video.currentTime!==lastVideo&&now-lastDetect>75){
    lastVideo=video.currentTime;lastDetect=now;
    try{
      const result=landmarker.detectForVideo(video,now),lm=result.landmarks?.[0];drawHand(lm);
      if(lm){
        missFrames=0;lastSeen=now;
        // Pinch takes priority: a thumb-finger pinch also reads as a partial fist.
        const candidate=classifyPinch(lm)||classifyHand(lm),gesture=latch.update(candidate,now);
        if(!photoMode)handState.textContent=candidate==='pinch-index'?'拇指+食指 · 聚成照片':candidate==='pinch-middle'?'拇指+中指 · 翻面':candidate==='open'?'张开手掌 · 星尘':candidate==='fist'?'握拳 · 成树':'已发现手掌';
        // 预览是 scaleX(-1) 镜像显示的：手在预览左侧时 MediaPipe 原始 lm.x 偏大。
        // shader 中 x'=cos*x+sin*z（正角度=树正面往屏幕右移），因此 (.5-x) 让树正面/顶部朝手所在的一侧转。
        tree.handTurn=(.5-lm[9].x)*3;
        if(gesture){
          if(gesture==='pinch-index')enterPhoto();
          else if(gesture==='pinch-middle')flipPhoto();
          else if(gesture==='open'){
            if(photoMode)exitPhoto();
            else{setBurst(true,'gesture');status.textContent='星光为你散开。轻轻握拳，让它重新成树。';}
          }else if(gesture==='fist'&&!photoMode){setBurst(false,'gesture');status.textContent='星光回到你身边。张开手掌，再许一个愿。';}
        }
      }else if(++missFrames>=MISS_LIMIT){
        // 偶发漏检（<MISS_LIMIT 帧）不打断手势，避免手轻微抖动就把已累积的稳定状态清零。
        latch.reset();if(!photoMode)handState.textContent='将整只手放入画面';
        if(!photoMode&&now-lastSeen>2500)status.textContent='还没有看到手掌。请后退一点，让整只手出现在预览里。';
      }
    }catch(error){console.error('Hand tracking:',error);stopCamera('手势识别暂时中断，请重新启用。仍可点击星光图标体验。');return;}
  }
  inferenceFrame=requestAnimationFrame(trackHand);
}

document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(cameraActive||starting){pausedByVisibility=true;stopCamera('相机已暂停，回到页面后会自动恢复手势。');}
  }else if(pausedByVisibility&&!cameraActive&&!starting){pausedByVisibility=false;startCamera();}
});
window.addEventListener('pagehide',event=>{stopCamera();if(!event.persisted){tree.dispose();landmarker?.close();}});

// 默认即进入手势模式：页面就绪后自动请求相机，无需点击。
const autoStart=()=>setTimeout(()=>{if(!cameraActive&&!starting)startCamera();},450);
if(document.readyState==='complete')autoStart();else window.addEventListener('load',autoStart,{once:true});
