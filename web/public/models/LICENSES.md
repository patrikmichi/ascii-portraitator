# Cutout models and the runtime that runs them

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

## ONNX Runtime Web

- ONNX Runtime Web 1.31.1, served with the app.
- Source: <https://github.com/microsoft/onnxruntime/tree/v1.31.1>
- License: [MIT](onnxruntime-LICENSE.txt), Copyright (c) Microsoft Corporation.
- Its WebAssembly files contain third-party software, whose notices are in
  [ThirdPartyNotices](onnxruntime-ThirdPartyNotices.txt), as published for that release.

## Other models

Models added by the user, read from the model folder or run on fal.ai are not part of this
software and have their own licenses.
