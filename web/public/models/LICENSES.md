# Models and the runtime that runs them

## Portrait: MODNet

- Served with the app as `modnet-fp16-fa2fa546.onnx`. It is `onnx/model_fp16.onnx`, unchanged, from
  revision [fa2fa546052fba4c08921230a26cc69a333fca12](https://huggingface.co/Xenova/modnet/tree/fa2fa546052fba4c08921230a26cc69a333fca12)
  of `Xenova/modnet`, an ONNX conversion of MODNet whose model card is tagged Apache-2.0.
- Source: <https://github.com/ZHKKKe/MODNet>, by Zhanghan Ke, Jiayu Sun, Kaican Li, Qiong Yan and
  Rynson W.H. Lau.
- License: [Apache License 2.0](modnet-LICENSE.txt), a copy of the license file of the source
  repository. Its README states: "The code, models, and demos in this repository (excluding GIF
  files under the folder `doc/gif`) are released under the Apache License 2.0 license."
- Notices: the source repository has no NOTICE file, and its license file names no copyright holder.
  The conversion has neither.

What is not known:

- The conversion is by a third party, not by the authors. It does not say which of the authors'
  files it was made from or what was changed in converting it.
- The authors publish their pretrained weights on Google Drive, linked from the repository, rather
  than in it.
- No terms are stated for the training data. The [paper](https://arxiv.org/abs/2011.11961) describes
  annotated photos collected from Flickr, backgrounds from Open Images and a backbone pretrained on
  the Supervisely Person Segmentation dataset.

## Face detector: BlazeFace, short range

- Served with the app from `src/portrait/blaze-face-short-587fa34c.onnx`
  (SHA-256 `587fa34c93de9a523e691669d2405671d67faad86e595e9a63c6d3db401f18f4`). It is
  `models/blaze_face_short_range.onnx`, unchanged, from revision
  [6b3dcfdd87c36a157477329821bab552eddc8f79](https://huggingface.co/unity/inference-engine-blaze-face/tree/6b3dcfdd87c36a157477329821bab552eddc8f79)
  of `unity/inference-engine-blaze-face`, Unity's conversion of the model to ONNX, tagged Apache-2.0.
- Source: Google's MediaPipe
  [`blaze_face_short_range.tflite`](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite)
  (SHA-256 `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`). On random inputs the
  outputs of the two files differ by less than 0.0003.
- Authors: Valentin Bazarevsky and others at Google.
- License: [Apache License 2.0](blazeface-LICENSE.txt), as stated in Google's
  [model card](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20(Short%20Range).pdf)
  (June 9, 2021).
- Training data: the model card says it was trained and evaluated on consented images of people
  using a mobile AR application. The images themselves are not published.
- The model card puts surveillance and identity recognition out of scope. The app uses it only to
  place detail in the picture.

## ONNX Runtime Web

- ONNX Runtime Web 1.31.1, served with the app.
- Source: <https://github.com/microsoft/onnxruntime/tree/v1.31.1>
- License: [MIT](onnxruntime-LICENSE.txt), Copyright (c) Microsoft Corporation.
- Its WebAssembly files contain third-party software, whose notices are in
  [ThirdPartyNotices](onnxruntime-ThirdPartyNotices.txt), as published for that release.

## Other models

Models added by the user, read from the model folder or run on fal.ai are not part of this
software and have their own licenses.
