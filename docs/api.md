# Local API

The program serves the editor on `127.0.0.1` and a small API for what a browser cannot do by itself. Every call needs the header `X-Portraitator-Token` with the token of the running app, which only a tab opened from the program's link gets. Requests from other pages are refused, and calls other than `GET` need the editor's own `Origin`.

A failure answers with its HTTP status and `{ "error": "text for the user" }`.

## Models and cutouts

| Call | Request | Answer |
|---|---|---|
| `GET /api/capabilities` | | `{ "models": true, "fal": false }`; `fal` is true when there is a fal.ai key |
| `GET /api/models` | | your own cutout models |
| `GET /api/models/{id}/file` | | the ONNX file |
| `POST /api/fal/mask` | multipart: `image` (PNG or JPEG, 8 MB at most), `endpoint`, `output` (`cutout` or `mask`, for custom endpoints) | a grayscale PNG mask |

## Image generation

Pictures are made at fal.ai with your own key, which costs money on your account. `portraitator fal login` stores the key.

| Call | Request | Answer |
|---|---|---|
| `GET /api/fal/catalog` | | the listed models |
| `POST /api/fal/estimate` | JSON: `endpoint`, `size`, `images` (their number) | the expected price |
| `POST /api/fal/generations` | multipart: `endpoint`, `prompt`, `size`, and `image` up to four times | `202 { "id": "…" }` |
| `GET /api/fal/generations` | | all generations, the newest first |
| `GET /api/fal/generations/{id}` | | one generation |
| `GET /api/fal/generations/{id}/file` | | the picture of a finished one |
| `POST /api/fal/generations/{id}/cancel` | | the generation |
| `DELETE /api/fal/generations/{id}` | | `204`; removes an ended one and its picture |

### Listed models and prices

Prices are in US dollars for one picture, as read from each model's page at `https://fal.ai/models/<endpoint>` on 2026-12-31. [`models.json`](../internal/fal/models.json) holds them with that date.

| Endpoint | Pictures sent | 1K | 2K |
|---|---|---|---|
| `fal-ai/nano-banana-2` | none | 0.08 | 0.12 |
| `blackforestlabs/flux-3/text-to-image` | none | 0.048 | 0.10 |
| `fal-ai/nano-banana-pro` | none | 0.15 | 0.15 |
| `bytedance/seedream/v5/pro/text-to-image` | none | 0.0675 | 0.135 |
| `fal-ai/nano-banana-2/edit` | 1–4 | 0.08 | 0.12 |
| `blackforestlabs/flux-3/edit-image` | 1–4, 256 pixels a side at least | 0.048 | 0.10 |
| `fal-ai/nano-banana-pro/edit` | 1–4 | 0.15 | 0.15 |
| `bytedance/seedream/v5/pro/edit` | 1–4 | 0.0675 | 0.135 |

Seedream adds 0.0045 for each picture after the first, and fal.ai calls its prices tentative. FLUX 3 takes `size` as `1k` or `2k` and Seedream as `auto_1K` or `auto_2K`; the API takes `1K` and `2K` for all of them and translates.

Any other fal.ai endpoint ID works too. It gets the prompt and, when there are pictures, `image_urls`; it has no sizes and no stored price.

`GET /api/fal/catalog` answers with a list such as:

```json
[{ "endpoint": "fal-ai/nano-banana-2/edit", "label": "Nano Banana 2", "kind": "edit",
   "minImages": 1, "maxImages": 4,
   "sizes": [{ "size": "1K", "usd": 0.08 }, { "size": "2K", "usd": 0.12 }],
   "asOf": "2026-12-31" }]
```

### Price

```http
POST /api/fal/estimate
{ "endpoint": "fal-ai/nano-banana-2/edit", "size": "2K", "images": 2 }

{ "usd": 0.12, "source": "live" }
```

With a key, the program asks fal.ai's [price estimate](https://fal.ai/docs/platform-apis/v1/models/pricing/estimate) first, sending blank pictures and a stand-in prompt. When that gives no full price, the stored one is returned as `{ "usd": 0.12, "source": "stored", "asOf": "2026-12-31" }`. A price nobody knows is `{ "usd": null }`.

### Generations

```http
POST /api/fal/generations
endpoint=fal-ai/nano-banana-2/edit  prompt=Add a red hat  size=1K  image=@me.jpg

202 { "id": "K3VQJ7M2N5PZC7D4R2TFWYHAXB" }
```

```http
GET /api/fal/generations/K3VQJ7M2N5PZC7D4R2TFWYHAXB

{ "id": "K3VQJ7M2N5PZC7D4R2TFWYHAXB", "state": "done", "endpoint": "fal-ai/nano-banana-2/edit",
  "prompt": "Add a red hat", "size": "1K", "images": 1,
  "price": { "usd": 0.08, "source": "live" },
  "created": "2026-12-31T12:00:00Z", "type": "image/png" }
```

| `state` | Meaning |
|---|---|
| `running` | sent, and no result yet |
| `done` | the picture is saved |
| `failed` | `error` says why: the model refused, the time limit of three minutes passed, or the result could not be used |
| `cancelling` | fal.ai was asked to stop |
| `cancelled` | stopped without a result; when fal.ai did not confirm it, `error` says that it may still charge |

One generation runs at a time; another `POST` answers `409` and sends nothing. To run several, start each when the one before has ended. A generation that fal.ai finishes despite a cancellation ends as `done`, because it may be charged. Quitting the program cancels the running one.

A failure after the request has left ends its `error` with "fal.ai may still charge for this request." A request that fal.ai turns down when it arrives, with a 4xx status, does not. Asking for the state or the result is repeated after a network error, 429 or a server error until the time limit; the request itself is sent only once.

Only one open copy of the program changes the results: the first. In another one, `GET` calls work and show what the first has written, and starting, cancelling or deleting answers `409` with "Another open copy of the app is handling images." When the first one closes, the next such call takes over.

`cancel` answers with the generation as it is then, and `GET …/{id}/file` answers with the picture and its `Content-Type`.

### What is stored and sent

Records and results are kept in `portraitator/generations` in your data directory (`~/.local/share` on Linux, `~/Library/Application Support` on macOS, `%LocalAppData%` on Windows), readable only by you, until you delete them. A record holds the prompt. The pictures you send are not kept.

A picture is scaled to 2048 pixels at most and encoded anew, which leaves out metadata such as the place it was taken. Requests ask fal.ai to keep no history of them (`X-Fal-Store-IO: 0`) and to remove result files after an hour. The key goes only to `queue.fal.run` and `api.fal.ai`; results are downloaded without it, and never from a private address. The program's log holds neither prompts nor pictures.
