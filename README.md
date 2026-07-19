# Hand vs. Machine

A camera-controlled rock-paper-scissors game. Hold a clear gesture steady; the machine recognizes it and instantly plays the winning counter.

## Run it

Camera access requires a secure context, so serve the folder rather than opening `index.html` directly. For example:

```sh
npx serve .
```

Then open the localhost URL it prints and allow camera access. The first load downloads MediaPipe's hand-recognition model from its CDN.
