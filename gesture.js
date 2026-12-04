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

// Require a stable candidate, with a short cooldown to prevent noisy flicker.
export class GestureLatch {
  constructor(){this.candidate='neutral';this.since=0;this.lastChange=-1000;this.value='neutral';}
  update(next,now){
    if(next!==this.candidate){this.candidate=next;this.since=now;}
    if(next!=='neutral'&&next!==this.value&&now-this.since>=180&&now-this.lastChange>=420){this.value=next;this.lastChange=now;return next;}
    return null;
  }
  reset(){this.candidate=this.value='neutral';this.since=0;this.lastChange=-1000;}
}
