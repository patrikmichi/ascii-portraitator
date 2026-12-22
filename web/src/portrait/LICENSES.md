# Face detector

## BlazeFace, short range

- Served with the app from `blaze-face-short-587fa34c.onnx`
  (SHA-256 `587fa34c93de9a523e691669d2405671d67faad86e595e9a63c6d3db401f18f4`). It is
  `models/blaze_face_short_range.onnx`, unchanged, from revision
  [6b3dcfdd87c36a157477329821bab552eddc8f79](https://huggingface.co/unity/inference-engine-blaze-face/tree/6b3dcfdd87c36a157477329821bab552eddc8f79)
  of `unity/inference-engine-blaze-face`, Unity's conversion of the model to ONNX, tagged Apache-2.0.
- Source: Google's MediaPipe
  [`blaze_face_short_range.tflite`](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite)
  (SHA-256 `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`). On random inputs the
  outputs of the two files differ by less than 0.0003.
- Authors: Valentin Bazarevsky and others at Google.
- License: [Apache License 2.0](APACHE-LICENSE-2.0.txt), as stated in Google's
  [model card](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20(Short%20Range).pdf)
  (June 9, 2021).
- Training data: the model card says it was trained and evaluated on consented images of people
  using a mobile AR application. The images themselves are not published.
- The model card puts surveillance and identity recognition out of scope. The app uses it only to
  place detail in the picture.
