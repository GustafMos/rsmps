/**
 * The optional AI models RSMPS can use. DATA ONLY: nothing here is fetched, and nothing is ever downloaded unless the user presses
 * Download (src/io/models.ts). Models are never bundled with the app.
 *
 * Every entry pins ONE exact file: the URL contains a commit hash of the upstream repository (so the bytes cannot change under us),
 * and `bytes` + `sha256` are checked over the whole file after the download. A file that does not match is refused and nothing is stored.
 *
 * Only models whose licence allows use in a free tool belong here. Depth Anything V2 Small is Apache-2.0. The larger Depth Anything V2
 * models (Base, Large, Giant) are CC-BY-NC (non-commercial) and are deliberately not offered.
 *
 * AdaIN style transfer is two files (an encoder and a decoder) and therefore two entries; the AI Style Transfer node needs both.
 * The weights are the MIT-licensed ones of naoto0804/pytorch-AdaIN, exported to ONNX by axinc-ai/ailia-models and re-hosted on
 * Hugging Face (the repository's README states source and licence per file). The encoder is the first layers of VGG-19, whose original
 * weights the Visual Geometry Group published under CC BY 4.0, hence the extra credit in its attribution line.
 *
 * AI Mask is SlimSAM-77-uniform (Apache-2.0; a slimmed Segment Anything by Meta AI), two files (an encoder and a prompt encoder + mask decoder)
 * from the ONNX export by Xenova on Hugging Face.
 */

import { DEPTH_AI_MODEL } from '../engine/lib/depth-ai-bridge';
import { AI_MASK_MODEL } from '../engine/lib/ai-mask-bridge';
import { STYLE_AI_MODEL } from '../engine/lib/style-ai-bridge';
import { FIND_OBJECTS_MODEL, shapesModelPublished } from '../engine/lib/find-objects-bridge';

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
}

export const DEPTH_ANYTHING_V2_SMALL_ID = DEPTH_AI_MODEL.id;

export const MODEL_CATALOGUE: readonly ModelEntry[] = [
  {
    id: DEPTH_ANYTHING_V2_SMALL_ID,
    title: 'Depth Anything V2 Small',
    summary: 'Estimates a depth map from a single picture. Used by the AI Depth node.',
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
    inputMultiple: 14,
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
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
  // Find Objects: outlines (RF-DETR-Seg Nano, Roboflow, Apache-2.0, trained on COCO). Listed only once the file is pinned (see FIND_OBJECTS_MODEL: TODO, none published yet).
  ...(shapesModelPublished()
    ? [
        {
          id: FIND_OBJECTS_MODEL.id,
          title: 'Find Objects, shapes',
          summary: 'Gives each thing the Find Objects node finds its real outline instead of a box.',
          revision: FIND_OBJECTS_MODEL.revision,
          file: FIND_OBJECTS_MODEL.file,
          url: `https://huggingface.co/Roboflow/rf-detr-seg-nano-onnx/resolve/${FIND_OBJECTS_MODEL.revision}/${FIND_OBJECTS_MODEL.file}`,
          bytes: FIND_OBJECTS_MODEL.bytes,
          sha256: FIND_OBJECTS_MODEL.sha256,
          sizeLabel: FIND_OBJECTS_MODEL.sizeLabel,
          host: 'huggingface.co',
          license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
          attribution: 'RF-DETR by Roboflow, Apache-2.0; trained on COCO',
          sourceUrl: 'https://huggingface.co/Roboflow/rf-detr-seg-nano',
          homepage: 'https://github.com/roboflow/rf-detr',
          inputMultiple: 1,
          // The picture is squeezed to a 312 x 312 square and normalised with the ImageNet statistics.
          mean: [0.485, 0.456, 0.406] as [number, number, number],
          std: [0.229, 0.224, 0.225] as [number, number, number],
        },
      ]
    : []),
];

/** Both files of the style transfer model, in download order. */
export const STYLE_AI_MODEL_IDS: readonly string[] = [STYLE_AI_MODEL.encoder, STYLE_AI_MODEL.decoder];

/** Both files of the AI Mask model, in download order. */
export const AI_MASK_MODEL_IDS: readonly string[] = [AI_MASK_MODEL.encoder, AI_MASK_MODEL.decoder];

export function modelEntry(id: string): ModelEntry | null {
  return MODEL_CATALOGUE.find((m) => m.id === id) ?? null;
}
