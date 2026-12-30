/**
 * The optional AI models RSMPS can use. DATA ONLY: nothing here is fetched, and nothing is ever downloaded unless the user presses
 * Download (src/io/models.ts). Models are never bundled with the app.
 *
 * Every entry pins ONE exact file: the URL contains a commit hash of the upstream repository (so the bytes cannot change under us),
 * and `bytes` + `sha256` are checked over the whole file after the download. A file that does not match is refused and nothing is stored.
 *
 * Only models whose licence allows use in a free tool belong here. Depth Anything V2 Small and Depth Anything 3 Mono Large are
 * Apache-2.0. The larger Depth Anything V2 models (Base, Large, Giant) and Depth Anything 3 Large, Giant and Nested are CC-BY-NC
 * (non-commercial) and are deliberately not offered.
 *
 * AdaIN style transfer is two files (an encoder and a decoder) and therefore two entries; the AI Style Transfer node needs both.
 * The weights are the MIT-licensed ones of naoto0804/pytorch-AdaIN, exported to ONNX by axinc-ai/ailia-models and re-hosted on
 * Hugging Face (the repository's README states source and licence per file). The encoder is the first layers of VGG-19, whose original
 * weights the Visual Geometry Group published under CC BY 4.0, hence the extra credit in its attribution line.
 *
 * AI Mask is SlimSAM-77-uniform (Apache-2.0; a slimmed Segment Anything by Meta AI), two files (an encoder and a prompt encoder + mask decoder)
 * from the ONNX export by Xenova on Hugging Face.
 *
 * DINOv2 small (Apache-2.0, Meta AI; the ONNX export by onnx-community) gives the image features behind Match Cut's Custom region pattern.
 */

import { DEPTH_AI_INPUT, DEPTH_AI_LARGE_MODEL, DEPTH_AI_MODEL } from '../engine/lib/depth-ai-bridge';
import { AI_MASK_MODEL } from '../engine/lib/ai-mask-bridge';
import { REGION_MODEL } from '../engine/lib/match-region-bridge';
import { STYLE_AI_MODEL } from '../engine/lib/style-ai-bridge';
import { NEDO_MODEL } from '../engine/lib/cloth/neural/weights-bridge';

export interface ModelEntry {
  /** Stable id, also the storage key. */
  id: string;
  title: string;
  /** One sentence for the add-ons list. */
  summary: string;
  /** The exact file to download (pinned revision). */
  url: string;
  /** Upstream repository revision the URL points at. */
  revision: string;
  /** File name inside the repository. */
  file: string;
  /** Exact size in bytes. */
  bytes: number;
  /** SHA-256 of the whole file, lower-case hex. */
  sha256: string;
  /** Shown to the user before the download. */
  sizeLabel: string;
  host: string;
  license: { name: string; url: string };
  /** Credit line shown next to the model and in the third-party notices. */
  attribution: string;
  /** Where the model comes from (the page a user can read). */
  sourceUrl: string;
  /** The upstream authors' page. */
  homepage: string;
  /** Model input: a multiple of this, any size (the export has dynamic axes). */
  inputMultiple: number;
  /** ImageNet statistics the picture is normalised with (from the export's preprocessor_config.json). */
  mean: [number, number, number];
  std: [number, number, number];
  /** The file takes only these square inputs, in half precision (and answers in half precision). */
  squareSizes?: readonly number[];
}

export const DEPTH_ANYTHING_V2_SMALL_ID = DEPTH_AI_MODEL.id;
export const DEPTH_ANYTHING_3_LARGE_ID = DEPTH_AI_LARGE_MODEL.id;

export const MODEL_CATALOGUE: readonly ModelEntry[] = [
  {
    id: DEPTH_ANYTHING_V2_SMALL_ID,
    title: 'Depth Anything V2 Small',
    summary: 'Estimates a depth map from a single picture. Used by the AI Depth and Live Depth nodes.',
    revision: DEPTH_AI_MODEL.revision,
    file: 'onnx/model_fp16.onnx',
    url: `https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/${DEPTH_AI_MODEL.revision}/onnx/model_fp16.onnx`,
    bytes: 49642442,
    sha256: '2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04',
    sizeLabel: '50 MB',
    host: 'huggingface.co',
    license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    attribution: 'Depth Anything V2 Small © the Depth Anything authors, Apache-2.0',
    sourceUrl: 'https://huggingface.co/onnx-community/depth-anything-v2-small',
    homepage: 'https://huggingface.co/depth-anything/Depth-Anything-V2-Small',
    inputMultiple: DEPTH_AI_INPUT.multiple,
    mean: [...DEPTH_AI_INPUT.mean] as [number, number, number],
    std: [...DEPTH_AI_INPUT.std] as [number, number, number],
  },
  {
    id: DEPTH_ANYTHING_3_LARGE_ID,
    title: 'Depth Anything 3 Mono Large',
    summary: 'Much finer depth (thin things, hard outlines) for the AI Depth node: set its Model to Large. Slower, and needs a computer with a graphics card.',
    revision: DEPTH_AI_LARGE_MODEL.revision,
    file: 'da-v3-mono-large_q4f16_opset21_optimized.onnx',
    url: `https://huggingface.co/Jens-Duttke/Depth-Anything-3-MONO-ONNX/resolve/${DEPTH_AI_LARGE_MODEL.revision}/da-v3-mono-large_q4f16_opset21_optimized.onnx`,
    bytes: 352473291,
    sha256: 'a910dddbae9572da268efba6cf3d3c0cca83cffcfabfa6b31d13debf4cab268d',
    sizeLabel: '352 MB',
    host: 'huggingface.co',
    license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    attribution: 'Depth Anything 3 Mono Large © ByteDance Seed, Apache-2.0; ONNX export by Jens Duttke',
    sourceUrl: 'https://huggingface.co/Jens-Duttke/Depth-Anything-3-MONO-ONNX',
    homepage: 'https://huggingface.co/depth-anything/DA3MONO-LARGE',
    inputMultiple: DEPTH_AI_INPUT.multiple,
    mean: [...DEPTH_AI_INPUT.mean] as [number, number, number],
    std: [...DEPTH_AI_INPUT.std] as [number, number, number],
    squareSizes: DEPTH_AI_LARGE_MODEL.squareSizes,
  },
  {
    id: STYLE_AI_MODEL.encoder,
    title: 'AdaIN style transfer, encoder',
    summary: 'Reads a picture into the features its style is measured on. Used by the AI Style Transfer node, together with the decoder.',
    revision: STYLE_AI_MODEL.revision,
    file: 'adain-vgg.onnx',
    url: `https://huggingface.co/Bildaro/lintabsort-aidan/resolve/${STYLE_AI_MODEL.revision}/adain-vgg.onnx`,
    bytes: 14025860,
    sha256: 'ac62bbef78a38bd952364c6db91048ab9703ebc7ee45ebb06e6438e5f5da4de4',
    sizeLabel: '14 MB',
    host: 'huggingface.co',
    license: { name: 'MIT', url: 'https://github.com/naoto0804/pytorch-AdaIN/blob/master/LICENSE' },
    attribution: 'AdaIN style transfer (Huang and Belongie 2017), weights © Naoto Inoue, MIT; encoder from VGG-19 © Visual Geometry Group, University of Oxford, CC BY 4.0',
    sourceUrl: 'https://huggingface.co/Bildaro/lintabsort-aidan',
    homepage: 'https://github.com/naoto0804/pytorch-AdaIN',
    // The picture is given as it is (0..1): the export has VGG's own colour correction built in. One feature cell is 8 pixels.
    inputMultiple: STYLE_AI_MODEL.stride,
    mean: [0, 0, 0],
    std: [1, 1, 1],
  },
  {
    id: STYLE_AI_MODEL.decoder,
    title: 'AdaIN style transfer, decoder',
    summary: 'Paints a picture from restyled features. Used by the AI Style Transfer node, together with the encoder.',
    revision: STYLE_AI_MODEL.revision,
    file: 'adain-decoder.onnx',
    url: `https://huggingface.co/Bildaro/lintabsort-aidan/resolve/${STYLE_AI_MODEL.revision}/adain-decoder.onnx`,
    bytes: 14026124,
    sha256: 'a549863dfcf18f747d615794cb58a663d2fc829fa36c3fef18355c1e7f4843db',
    sizeLabel: '14 MB',
    host: 'huggingface.co',
    license: { name: 'MIT', url: 'https://github.com/naoto0804/pytorch-AdaIN/blob/master/LICENSE' },
    attribution: 'AdaIN style transfer (Huang and Belongie 2017), weights © Naoto Inoue, MIT',
    sourceUrl: 'https://huggingface.co/Bildaro/lintabsort-aidan',
    homepage: 'https://github.com/naoto0804/pytorch-AdaIN',
    inputMultiple: STYLE_AI_MODEL.stride,
    mean: [0, 0, 0],
    std: [1, 1, 1],
  },
  {
    id: AI_MASK_MODEL.encoder,
    title: 'AI Mask, picture reader',
    summary: 'Reads a picture once so the AI Mask node can answer every tap quickly. Used together with the mask maker.',
    revision: AI_MASK_MODEL.revision,
    file: 'onnx/vision_encoder_fp16.onnx',
    url: `https://huggingface.co/Xenova/slimsam-77-uniform/resolve/${AI_MASK_MODEL.revision}/onnx/vision_encoder_fp16.onnx`,
    bytes: 12170657,
    sha256: '11aaeb49c75e7b3f4cbf8a32c2c819406520c6b3affb4068ff474b2240c8aa38',
    sizeLabel: '12 MB',
    host: 'huggingface.co',
    license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    attribution: 'SlimSAM-77 © the SlimSAM authors (based on Segment Anything by Meta AI), Apache-2.0; ONNX export by Xenova',
    sourceUrl: 'https://huggingface.co/Xenova/slimsam-77-uniform',
    homepage: 'https://github.com/czg1225/SlimSAM',
    // The picture is scaled so its long side is 1024, normalised with the ImageNet statistics and padded to a 1024 square.
    inputMultiple: 1,
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
  },
  {
    id: AI_MASK_MODEL.decoder,
    title: 'AI Mask, mask maker',
    summary: 'Turns the points you tap into a cutout. Used by the AI Mask node, together with the picture reader.',
    revision: AI_MASK_MODEL.revision,
    file: 'onnx/prompt_encoder_mask_decoder_fp16.onnx',
    url: `https://huggingface.co/Xenova/slimsam-77-uniform/resolve/${AI_MASK_MODEL.revision}/onnx/prompt_encoder_mask_decoder_fp16.onnx`,
    bytes: 8550118,
    sha256: 'df24d49a6f1a5dc0dbbecd84ca0fff9f14c76e63b81fd35c2b92c1321b007f71',
    sizeLabel: '9 MB',
    host: 'huggingface.co',
    license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    attribution: 'SlimSAM-77 © the SlimSAM authors (based on Segment Anything by Meta AI), Apache-2.0; ONNX export by Xenova',
    sourceUrl: 'https://huggingface.co/Xenova/slimsam-77-uniform',
    homepage: 'https://github.com/czg1225/SlimSAM',
    // The picture is scaled so its long side is 1024, normalised with the ImageNet statistics and padded to a 1024 square.
    inputMultiple: 1,
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
  },
  {
    id: REGION_MODEL.id,
    title: 'DINOv2 small',
    summary: 'Compares what parts of pictures look like. Used by the Match Cut node, pattern Custom region.',
    revision: REGION_MODEL.revision,
    file: 'onnx/model_fp16.onnx',
    url: `https://huggingface.co/onnx-community/dinov2-small/resolve/${REGION_MODEL.revision}/onnx/model_fp16.onnx`,
    bytes: 44420939,
    sha256: '16845e153bbaf3fd1ef8a2154c454940f901f6fe8a80dd4c6c319eaecdb4d2ee',
    sizeLabel: REGION_MODEL.sizeLabel,
    host: 'huggingface.co',
    license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    attribution: 'DINOv2 small © Meta Platforms, Inc., Apache-2.0; ONNX export by onnx-community',
    sourceUrl: 'https://huggingface.co/onnx-community/dinov2-small',
    homepage: 'https://huggingface.co/facebook/dinov2-small',
    // Both sides a multiple of the 14 pixel patch.
    inputMultiple: 14,
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
  },
  {
    id: NEDO_MODEL.id,
    title: 'Neural cloth solver',
    summary: 'The learned solver behind Neural cloth (Flag, Cape, Cloth, Solver setting): finer, more natural folds, worked out ahead of time.',
    revision: NEDO_MODEL.revision,
    file: 'checkpoints/2026-12-05.pt',
    url: `https://raw.githubusercontent.com/zhojyu/nedo/${NEDO_MODEL.revision}/checkpoints/2026-12-05.pt`,
    bytes: 462235,
    sha256: '2be06733c735120e89ad008b1a79e216290a3026db9b83d5cb6389e06b3c498f',
    sizeLabel: '0.5 MB',
    host: 'raw.githubusercontent.com',
    license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    attribution: 'Neural Deformable Optimizer (NeDO) weights © Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin, Anka He Chen, Apache-2.0',
    sourceUrl: 'https://github.com/zhojyu/nedo',
    homepage: 'https://github.com/zhojyu/nedo',
    // Not an ONNX model: neutral values, as the AdaIN entries do. The app reads the file itself (src/engine/lib/cloth/neural/pt.ts).
    inputMultiple: 1,
    mean: [0, 0, 0],
    std: [1, 1, 1],
  },
  // Object Detection' outline model (RF-DETR-Seg Nano) ships with the app like the object finder: it is not listed here. See FIND_OBJECTS_MODEL.
];

/** Both files of the style transfer model, in download order. */
export const STYLE_AI_MODEL_IDS: readonly string[] = [STYLE_AI_MODEL.encoder, STYLE_AI_MODEL.decoder];

/** Both files of the AI Mask model, in download order. */
export const AI_MASK_MODEL_IDS: readonly string[] = [AI_MASK_MODEL.encoder, AI_MASK_MODEL.decoder];

export function modelEntry(id: string): ModelEntry | null {
  return MODEL_CATALOGUE.find((m) => m.id === id) ?? null;
}
