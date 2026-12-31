// Ratios are relative to palm size, so distance from the camera does not
// determine the gesture. Finger curl uses all four fingers, not only thumb/index.
export function classifyHand(lm) {
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const palm=Math.max(distance(lm[0],lm[9]),.025);
  let extended=0;
  for(const [tip,pip] of [[8,6],[12,10],[16,14],[20,18]]) {
    if(distance(lm[tip],lm[0])>distance(lm[pip],lm[0])*1.22 && distance(lm[tip],lm[pip])/palm>.32) extended++;
  }
  return extended>=3?'open':extended<=1?'fist':'neutral';
}

// Pinch detection: thumb tip (4) touching index tip (8) or middle tip (12).
// Distance is normalised by palm size so it works near or far from the camera.
// Return 'pinch-index' | 'pinch-middle' | null. The caller should test this
// before classifyHand because a pinch also looks like a partial fist.
export function classifyPinch(lm) {
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const palm=Math.max(distance(lm[0],lm[9]),.025);
  const tipIndex=distance(lm[4],lm[8])/palm;
  const tipMiddle=distance(lm[4],lm[12])/palm;
  const THRESHOLD=.38;
  // The pinching finger must be close to the thumb AND clearly closer than the
  // other finger. A fist keeps both tips near the thumb at similar distances,
  // so the ratio guard stops a fist from being read as a pinch.
  if(tipIndex<THRESHOLD&&tipIndex<tipMiddle*.7)return 'pinch-index';
  if(tipMiddle<THRESHOLD&&tipMiddle<tipIndex*.7)return 'pinch-middle';
  return null;
}

// Require a brief stable candidate + short cooldown to prevent flicker, but keep
// it responsive: ~130ms settle and ~340ms cooldown feel immediate by hand.
export class GestureLatch {
  constructor(){this.candidate='neutral';this.since=0;this.lastChange=-1000;this.value='neutral';}
  update(next,now){
    if(next!==this.candidate){this.candidate=next;this.since=now;}
    if (next === 'neutral' && now - this.since >= 130 && this.value.startsWith('pinch-')) {
      this.value = 'neutral';
    }
    if(next!=='neutral'&&next!==this.value&&now-this.since>=130&&now-this.lastChange>=340){this.value=next;this.lastChange=now;return next;}
    return null;
  }
  reset(){this.candidate=this.value='neutral';this.since=0;this.lastChange=-1000;}
}

// A held pinch, ambiguous fist, or lost tracking never counts as a release.
export class IndexPinchLatch {
  constructor(){this.armed=true;this.candidate=null;this.since=0;this.lastChange=-1000;}
  update(lm,now){
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
    const gap=distance(lm[4],lm[8])/Math.max(distance(lm[0],lm[9]),.025);
    const next=gap>.55?'released':classifyPinch(lm)==='pinch-index'?'contact':null;
    if(next!==this.candidate){this.candidate=next;this.since=now;}
    if(!next||now-this.since<130)return false;
    if(next==='released')this.armed=true;
    if(next==='contact'&&this.armed&&now-this.lastChange>=340){
      this.armed=false;this.lastChange=now;return true;
    }
    return false;
  }
  miss(){this.candidate=null;}
  reset(){this.armed=true;this.candidate=null;this.since=0;this.lastChange=-1000;}
}
