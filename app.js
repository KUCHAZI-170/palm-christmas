import { ParticleTree } from './particles.js?v=7';
import { classifyHand, classifyPinch, GestureLatch, IndexPinchLatch } from './gesture.js?v=13';
import { createHandCamera } from './camera.js?v=7';

const $=id=>document.getElementById(id);
const status=$('status'),cameraButton=$('camera'),burstButton=$('burst'),video=$('camera-video'),panel=$('camera-panel'),handState=$('hand-state'),photoCard=$('photo-card');
const cameraNotice = $('camera-notice');
const photoFaces=photoCard.querySelectorAll('.photo-face'); // [0]=正面 [1]=背面
const photoImages = Array.from(photoFaces, face => face.querySelector('img'));
const photoPairs = [
  photoImages.map(image => image.getAttribute('src')),
  ['./vendor/ph_4dac1f936c28417fb2a4.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_3278de13e1a14a45b302.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_eb54d3618f0f4c6ba192.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_8aa023f41fb3427e91d4.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_f926187b5d8a4ff18d36.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_ece0a567b33c44b8aeec.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_a43837ed38704a0690dd.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_823984acf82546e1a023.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_886953727c214db9a783.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_ea7d747ffebe4844adcf.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_19552d442f944764a3bc.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_3e91a5a5484f457c9c97.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_ac54fa4fb10745c4bed0.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_43d50f8ea99e4f8f9c45.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_3b373c29084d442a8951.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_224b2a4428b14af08e2b.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_ed74b2eeb5164b37a1f2.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_bd736bdf03d043d7a256.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_cde0e5a9aae74c78b5d5.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_bb3ba811a1a646d19f08.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
  ['./vendor/ph_b486aa5754994986ab2d.jpg', './vendor/ph_c8f3ad01e74b49d8aa2c.png'],
];
let flipTimer=0;
const tree=new ParticleTree($('tree'),{onError(){ $('render-error').hidden=false; burstButton.disabled=true;cameraButton.disabled=true; }});
window.__tree=tree; // 调试/无头验证句柄：可直接读写 handTurn 驱动转向
let scattered=false,missFrames=0;
const MISS_LIMIT=5; // 连续漏检超过 5 帧（约 375ms）才判定手真正离开，容忍偶发抖动/漏检
let photoMode=null; // null | 'front' | 'back'
let photoIndex = 0;
const latch=new GestureLatch();
const indexPinch=new IndexPinchLatch();

function setBurst(value,source='touch'){
  if (!value && photoMode) exitPhoto(false);
  scattered=value;tree.setBurst(value);
  const label=value?'让星光成树':'让星光散开';
  burstButton.setAttribute('aria-pressed',String(value));
  burstButton.setAttribute('aria-label',label);burstButton.title=label;
  if(source==='touch')status.textContent=value?'星光已散开，再点一次让它回到你身边。':'星光回到你身边，点一下可以再散开。';
}
burstButton.addEventListener('click',()=>setBurst(!scattered));
document.addEventListener('keydown',event=>{if(event.code==='Space'&&!['BUTTON','INPUT','SUMMARY','A'].includes(document.activeElement?.tagName)){event.preventDefault();setBurst(!scattered);}});

// The photo is an overlay on the stardust scene.
function showFace(mode){const back=mode==='back';photoFaces[0].classList.toggle('active',!back);photoFaces[1].classList.toggle('active',back);}
function enterPhoto(){
  if (!scattered) return;
  if (photoMode && photoIndex === photoPairs.length - 1) {
    exitPhoto(false);
    latch.reset();
    status.textContent='照片已全部展示。可以继续张掌、握拳，或再次捏合食指从第一张开始。';
    handState.textContent='照片展示完成';
    return;
  }
  photoIndex = photoMode ? photoIndex + 1 : 0;
  photoCard.classList.toggle('second-photo', photoIndex > 0);
  photoImages[0].style.objectPosition = photoIndex === 1 ? 'center 69%' : 'center';
  photoImages.forEach((image, side) => {
    image.src = photoPairs[photoIndex][side];
  });
  photoMode='front';clearTimeout(flipTimer);photoCard.classList.remove('flipping');showFace('front');photoCard.classList.add('show');
  status.textContent=photoIndex===photoPairs.length-1
    ?'这是最后一张照片。拇指碰中指翻面，松开食指后再次捏合结束展示。'
    :`照片 ${photoIndex + 1}/${photoPairs.length}。松开食指后再次捏合切换下一张，拇指碰中指翻面。`;
  handState.textContent=`照片 ${photoIndex + 1} · 正面`;
}
function flipPhoto(){
  if (!scattered || !photoMode) return;
  photoMode=photoMode==='front'?'back':'front';
  const mode=photoMode;
  // 2D 压扁动画：中点（约 260ms）切换 visible 面，视觉上像翻到背面
  photoCard.classList.remove('flipping');void photoCard.offsetWidth;photoCard.classList.add('flipping');
  clearTimeout(flipTimer);flipTimer=setTimeout(()=>{showFace(mode);},260);
  status.textContent=mode==='back'?'照片翻到了背面。':'照片翻回正面。';
  handState.textContent=`照片 ${photoIndex + 1} · ${mode === 'back' ? '背面' : '正面'}`;
}
function exitPhoto(restoreTree = true){
  if(!photoMode)return;
  photoMode=null;clearTimeout(flipTimer);photoCard.classList.remove('show','flipping','flipped');showFace('front');
  if (restoreTree) setBurst(false,'gesture');
  status.textContent=restoreTree?'星光回到你身边。张开手掌，再许一个愿。':'照片已收起，星尘仍在你身边。';
}
window.__photo={enter:enterPhoto,flip:flipPhoto,exit:exitPhoto,get mode(){return photoMode;}};

const overlay=$('hand-overlay'),ctx=overlay.getContext('2d');
const connections=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
function drawHand(lm){
  if(video.videoWidth&&(overlay.width!==video.videoWidth||overlay.height!==video.videoHeight)){overlay.width=video.videoWidth;overlay.height=video.videoHeight;}
  ctx.clearRect(0,0,overlay.width,overlay.height);if(!lm)return;
  ctx.strokeStyle='#d4eef8';ctx.fillStyle='#fff';ctx.lineWidth=1.5;
  ctx.beginPath();for(const [a,b] of connections){ctx.moveTo(lm[a].x*overlay.width,lm[a].y*overlay.height);ctx.lineTo(lm[b].x*overlay.width,lm[b].y*overlay.height);}ctx.stroke();
  for(const p of lm){ctx.beginPath();ctx.arc(p.x*overlay.width,p.y*overlay.height,2.5,0,Math.PI*2);ctx.fill();}
}
function handleHand(landmarks, now) {
  drawHand(landmarks);
  if (!landmarks) {
    indexPinch.miss();
    if (++missFrames === MISS_LIMIT) {
      latch.reset();
      if (!photoMode) handState.textContent = '将整只手放入画面';
    }
    return;
  }

  missFrames = 0;
  const pinch = classifyPinch(landmarks);
  const nextPhoto = indexPinch.update(landmarks,now);
  if (photoMode) {
    const gesture=latch.update(pinch==='pinch-middle'?'pinch-middle':'neutral',now);
    if(nextPhoto)enterPhoto();
    else if(gesture==='pinch-middle')flipPhoto();
    return;
  }
  if(scattered && nextPhoto){enterPhoto();latch.reset();return;}
  const candidate = pinch ? 'neutral' : classifyHand(landmarks);
  const gesture = latch.update(candidate, now);
  if (!photoMode) {
    const labels = {
      'pinch-index': '拇指+食指 · 打开照片',
      'pinch-middle': '拇指+中指 · 翻面',
      open: '张开手掌 · 星尘',
      fist: '握拳 · 成树',
    };
    handState.textContent = labels[candidate] || '已发现手掌';
  }
  // The preview is mirrored, so moving left increases the raw landmark x.
  tree.handTurn = (.5 - landmarks[9].x) * 3;

  if (gesture === 'open') {
    if (photoMode) exitPhoto();
    else {
      setBurst(true, 'gesture');
      status.textContent = '星光为你散开。轻轻握拳，让它重新成树。';
    }
  } else if (gesture === 'fist' && !photoMode) {
    setBurst(false, 'gesture');
    status.textContent = '星光回到你身边。张开手掌，再许一个愿。';
  }
}

const camera = createHandCamera(video, {
  onState(state, message) {
    const active = state === 'active';
    const pending = ['permission', 'video', 'model'].includes(state);
    const label = active ? '关闭手势' : pending ? '取消启用' : '启用手势';
    cameraButton.dataset.state = state;
    cameraButton.dataset.error = String(state === 'error');
    cameraButton.setAttribute('aria-pressed', String(active));
    cameraButton.setAttribute('aria-label', label);
    cameraButton.title = label;
    panel.hidden = !['video', 'model', 'active'].includes(state);
    handState.textContent = message;
    status.textContent = message;
    cameraNotice.textContent = message;
    cameraNotice.hidden = state !== 'error' && state !== 'permission';
  },
  onFrame: handleHand,
  onStop() {
    panel.hidden = true;
    drawHand(null);
    exitPhoto();
    latch.reset();
    indexPinch.miss();
    tree.handTurn = 0;
    missFrames = 0;
  },
});

const initialCamera = setTimeout(() => {
  if (!cameraButton.disabled) camera.enable();
}, 450);
cameraButton.addEventListener('click', () => {
  clearTimeout(initialCamera);
  camera.toggle();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) camera.suspend();
  else camera.resume();
});
window.addEventListener('pagehide', event => {
  camera.suspend();
  if (!event.persisted) tree.dispose();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) camera.resume();
});
