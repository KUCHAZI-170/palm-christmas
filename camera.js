const FRAME_INTERVAL = 75;
const FRAME_TIMEOUT = 4000;

function isAppleMobile() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

async function loadTracker(delegate) {
  const { FilesetResolver, HandLandmarker } = await import('./vendor/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(new URL('./vendor', import.meta.url).href);
  return HandLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: new URL('./vendor/hand_landmarker.task', import.meta.url).href,
      delegate,
    },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: .5,
    minHandPresenceConfidence: .5,
    minTrackingConfidence: .45,
  });
}

export function createHandCamera(video, { onState, onFrame, onStop }, createTracker = loadTracker) {
  const appleMobile = isAppleMobile();
  const frameCanvas = appleMobile ? document.createElement('canvas') : null;
  const frameContext = frameCanvas?.getContext('2d');
  let preferCpu = appleMobile;
  let wanted = false;
  let session = null;
  let canRecover = true;

  function stop() {
    const previous = session;
    session = null;
    if (!previous) return;
    clearTimeout(previous.timer);
    cancelAnimationFrame(previous.frame);
    previous.stream?.getTracks().forEach(track => track.stop());
    video.pause();
    video.srcObject = null;
    previous.tracker?.close();
    onStop();
  }

  function fail(current, message) {
    if (session !== current) return;
    wanted = false;
    stop();
    onState('error', message);
  }

  function recover(current, message) {
    if (session !== current) return;
    if (!canRecover) {
      fail(current, message);
      return;
    }
    canRecover = false;
    stop();
    if (!document.hidden && wanted) void start();
  }

  function inputForFrame() {
    if (!frameContext) return video;
    // Safari feeds an ordinary 2D image to the CPU detector, independent of the video texture.
    const width = Math.min(video.videoWidth, 640);
    const height = Math.round(video.videoHeight * width / video.videoWidth);
    if (frameCanvas.width !== width || frameCanvas.height !== height) {
      frameCanvas.width = width;
      frameCanvas.height = height;
    }
    frameContext.drawImage(video, 0, 0, width, height);
    return frameCanvas;
  }

  function readFrame(current, now) {
    if (session !== current) return;
    const track = current.stream.getVideoTracks()[0];
    const freshFrame = track.readyState === 'live' && !track.muted && !video.paused &&
      video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 &&
      video.currentTime !== current.videoTime;

    if (freshFrame) {
      current.videoTime = video.currentTime;
      current.lastFrameAt = now;
      if (now - current.lastDetectionAt >= FRAME_INTERVAL) {
        current.lastDetectionAt = now;
        let landmarks;
        try {
          landmarks = current.tracker.detectForVideo(inputForFrame(), now).landmarks?.[0];
        } catch (error) {
          console.error('Hand tracking:', error);
          preferCpu = true;
          recover(current, '识别中断，点手掌图标重试');
          return;
        }
        if (!current.ready) {
          current.ready = true;
          onState('active', '将整只手放入画面');
        }
        onFrame(landmarks, now);
      }
    } else if (now - current.lastFrameAt >= FRAME_TIMEOUT) {
      recover(current, '相机画面中断，点手掌图标重试');
      return;
    }

    current.frame = requestAnimationFrame(time => readFrame(current, time));
  }

  async function start() {
    if (session || !wanted || document.hidden) return;
    if (!isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      wanted = false;
      onState('error', '请用 Safari 打开 HTTPS 页面后启用手势');
      return;
    }

    const current = { stream: null, tracker: null, frame: 0, timer: 0, ready: false };
    session = current;
    onState('permission', '请允许使用摄像头');
    let phase = 'permission';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } },
      });
      if (session !== current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }

      current.stream = stream;
      phase = 'video';
      const track = stream.getVideoTracks()[0];
      track.addEventListener('ended', () => recover(current, '相机已断开，点手掌图标重试'), { once: true });
      // Reveal the inline preview before asking Safari to play the stream.
      onState('video', '正在连接相机');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      current.timer = setTimeout(() => recover(current, '相机画面未启动，点手掌图标重试'), 8000);
      await video.play();
      if (session !== current) return;
      clearTimeout(current.timer);

      phase = 'model';
      onState('model', '正在加载手势识别');
      current.timer = setTimeout(() => fail(current, '手势模型加载超时，点手掌图标重试'), 30000);
      let tracker;
      if (preferCpu) {
        tracker = await createTracker('CPU');
      } else {
        try {
          tracker = await createTracker('GPU');
        } catch (error) {
          if (session !== current) return;
          preferCpu = true;
          tracker = await createTracker('CPU');
        }
      }
      if (session !== current) {
        tracker.close();
        return;
      }
      clearTimeout(current.timer);
      current.tracker = tracker;
      current.videoTime = -1;
      current.lastFrameAt = performance.now();
      current.lastDetectionAt = -Infinity;
      onState('video', '正在读取相机画面');
      current.frame = requestAnimationFrame(time => readFrame(current, time));
    } catch (error) {
      if (session !== current) return;
      console.error('Camera startup:', error);
      if (phase === 'permission' && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        fail(current, '请在 Safari 的网站设置中允许相机，再点手掌图标');
      } else if (phase === 'permission' && error.name === 'NotFoundError') {
        fail(current, '没有找到摄像头，仍可点星光图标体验');
      } else if (phase === 'permission' && error.name === 'NotReadableError') {
        fail(current, '相机无法使用，请关闭其他占用相机的页面，再点手掌图标');
      } else if (phase === 'video') {
        recover(current, '相机画面未启动，点手掌图标重试');
      } else {
        fail(current, '手势识别未能启动，点手掌图标重试');
      }
    }
  }

  return {
    enable() {
      wanted = true;
      canRecover = true;
      void start();
    },
    toggle() {
      if (session) {
        wanted = false;
        stop();
        onState('off', '手势已关闭');
      } else {
        this.enable();
      }
    },
    suspend: stop,
    resume() {
      if (session || !wanted || document.hidden) return;
      canRecover = true;
      void start();
    },
  };
}
