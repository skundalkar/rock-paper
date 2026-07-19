import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm';

const video = document.querySelector('#webcam');
const canvas = document.querySelector('#overlay');
const ctx = canvas.getContext('2d');
const display = document.querySelector('#gesture-name');
const icon = document.querySelector('#gesture-icon');
const message = document.querySelector('#message');
const meter = document.querySelector('#stability-bar');
const botHand = document.querySelector('#bot-hand');
const botChoice = document.querySelector('#bot-choice');
const humanScore = document.querySelector('#human-score');
const machineScore = document.querySelector('#machine-score');
const restartButton = document.querySelector('#restart');

const gestures = { rock: { emoji: '✊', label: 'ROCK' }, paper: { emoji: '✋', label: 'PAPER' }, scissors: { emoji: '✌️', label: 'SCISSORS' } };
const counters = { rock: 'paper', paper: 'scissors', scissors: 'rock' };
let detector, lastVideoTime = -1, recent = [], lockedUntil = 0, machineWins = 0;
let movementGate = null;
let changeCandidate = null;

async function setup() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await new Promise(resolve => video.addEventListener('loadeddata', resolve, { once: true }));
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    message.textContent = 'Show a clear rock, paper, or scissors gesture.';
    const vision = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
    detector = await HandLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1 });
    requestAnimationFrame(loop);
  } catch (error) {
    console.error(error);
    message.textContent = 'Camera access is needed to play. Please allow it and reload.';
    botChoice.textContent = 'CAMERA OFFLINE';
  }
}

function classify(points) {
  // Finger tips above their middle joints read as extended. Thumb is deliberately
  // ignored so the three classic signs work for either hand and camera mirroring.
  const raised = [8, 12, 16, 20].map(tip => points[tip].y < points[tip - 2].y - 0.025);
  const count = raised.filter(Boolean).length;
  if (count <= 1) return 'rock';
  if (count >= 3) return 'paper';
  if (raised[0] && raised[1] && !raised[2] && !raised[3]) return 'scissors';
  return null;
}

function convexHull(points) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const build = list => list.reduce((hull, point) => {
    while (hull.length >= 2 && cross(hull.at(-2), hull.at(-1), point) <= 0) hull.pop();
    hull.push(point); return hull;
  }, []);
  const lower = build(sorted), upper = build([...sorted].reverse());
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function drawCamera(points) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // First paint a mirrored, softened frame; this is all that remains visible
  // outside the detected hand.
  ctx.save(); ctx.filter = 'blur(18px)'; ctx.translate(canvas.width, 0); ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height); ctx.restore();
  if (!points) return;

  // A padded convex hull of the wrist and landmarks acts as a lightweight
  // hand-only mask without needing a separate segmentation model.
  const center = points.reduce((sum, p) => ({ x: sum.x + (1 - p.x) * canvas.width, y: sum.y + p.y * canvas.height }), { x: 0, y: 0 });
  center.x /= points.length; center.y /= points.length;
  const hull = convexHull(points.map(p => ({ x: (1 - p.x) * canvas.width, y: p.y * canvas.height })).map(p => ({ x: center.x + (p.x - center.x) * 1.16, y: center.y + (p.y - center.y) * 1.16 })));
  ctx.save(); ctx.beginPath(); hull.forEach((p, index) => index ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.clip();
  ctx.translate(canvas.width, 0); ctx.scale(-1, 1); ctx.drawImage(video, 0, 0, canvas.width, canvas.height); ctx.restore();
}

function draw(points) {
  drawCamera(points);
  ctx.save(); ctx.translate(canvas.width, 0); ctx.scale(-1, 1);
  ctx.strokeStyle = '#d7ff58'; ctx.fillStyle = '#ff5f9e'; ctx.lineWidth = 5;
  const edges = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  for (const [a,b] of edges) { ctx.beginPath(); ctx.moveTo(points[a].x * canvas.width, points[a].y * canvas.height); ctx.lineTo(points[b].x * canvas.width, points[b].y * canvas.height); ctx.stroke(); }
  for (const p of points) { ctx.beginPath(); ctx.arc(p.x * canvas.width, p.y * canvas.height, 5, 0, Math.PI * 2); ctx.fill(); }
  const wrist = points[0];
  const wristX = wrist.x * canvas.width, wristY = wrist.y * canvas.height;
  ctx.beginPath(); ctx.arc(wristX, wristY, 11, 0, Math.PI * 2); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '700 15px "Space Mono", monospace'; ctx.fillText('WRIST', wristX + 16, wristY - 15);
  ctx.restore();
}

function play(gesture, wrist) {
  const counter = counters[gesture];
  machineWins++;
  botHand.textContent = gestures[counter].emoji;
  botChoice.textContent = `COUNTER: ${gestures[counter].label}`;
  machineScore.textContent = String(machineWins).padStart(2, '0');
  message.textContent = `${gestures[counter].label} beats ${gestures[gesture].label}. Change your gesture for the next round.`;
  botHand.classList.remove('win'); void botHand.offsetWidth; botHand.classList.add('win');
  // A held pose cannot produce another turn. The next round is armed by a
  // confidently different gesture (five matching video frames), not merely by
  // waiting or repositioning the same pose.
  movementGate = { x: wrist.x, y: wrist.y, gesture };
  changeCandidate = null;
  recent = []; lockedUntil = performance.now() + 500;
}

function loop(now) {
  if (video.currentTime !== lastVideoTime && detector) {
    lastVideoTime = video.currentTime;
    const result = detector.detectForVideo(video, now);
    const points = result.landmarks[0];
    if (points) {
      draw(points);
      const gesture = classify(points);
      let gestureChanged = false;
      if (movementGate && gesture && gesture !== movementGate.gesture) {
        if (changeCandidate?.gesture === gesture) changeCandidate.frames++;
        else changeCandidate = { gesture, frames: 1 };
        gestureChanged = changeCandidate.frames >= 5;
      } else if (movementGate) {
        changeCandidate = null;
      }
      if (gestureChanged) {
        movementGate = null;
        recent = Array(5).fill(gesture);
        changeCandidate = null;
        message.textContent = 'New gesture confirmed. Ready.';
      }
      if (gesture) {
        icon.textContent = gestures[gesture].emoji; display.textContent = gestures[gesture].label;
        if (!movementGate && now > lockedUntil) recent = [...recent.slice(-7), gesture];
        if (movementGate) {
          display.textContent = changeCandidate ? `CHECKING NEW ${changeCandidate.gesture.toUpperCase()}...` : 'CHANGE GESTURE FOR NEXT ROUND';
          recent = [];
        }
      } else { display.textContent = 'MAKE A CLEAR GESTURE'; recent = []; }
    } else { drawCamera(); display.textContent = 'HAND NOT FOUND'; icon.textContent = '👋'; recent = []; }
    const stable = recent.length && recent.every(x => x === recent[0]);
    meter.style.width = `${Math.min(recent.length / 8, 1) * 100}%`;
    if (stable && recent.length >= 8 && now > lockedUntil) play(recent[0], result.landmarks[0][0]);
  }
  requestAnimationFrame(loop);
}

restartButton.addEventListener('click', () => {
  machineWins = 0;
  humanScore.textContent = '00';
  machineScore.textContent = '00';
  botHand.textContent = '🤖';
  botChoice.textContent = 'ANALYZING...';
  recent = [];
  movementGate = null;
  changeCandidate = null;
  lockedUntil = performance.now() + 300;
  meter.style.width = '0%';
  message.textContent = 'Game reset. Show a clear gesture to begin.';
});

setup();
