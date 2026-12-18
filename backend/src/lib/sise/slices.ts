import sharp from 'sharp';

/**
 * 세로로 긴 시세표를 읽기 좋은 조각으로 자른다.
 *
 * API 는 한 변이 8000px 를 넘는 이미지를 받지 않고, 그보다 작아도 긴 변에 맞춰 줄인다.
 * 1663×9518 짜리를 통째로 줄여 보내면 글자가 뭉개져 176 을 173 으로 읽는다(실측).
 * 잘라 보내면 원래 크기로 읽는다.
 */

/** 세로가 가로의 이 배를 넘으면 자른다 */
const LONG_RATIO = 1.8;
const PIECE_RATIO = 1.4;
const MIN_PIECE_HEIGHT = 1200;
const MAX_PIECES = 10;
const MAX_WIDTH = 4000;

export interface ImagePiece {
  data: Buffer;
  mimetype: string;
}

export async function sliceSheet(data: Buffer, mimetype: string): Promise<ImagePiece[]> {
  const meta = await sharp(data).metadata();
  const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
  const turned = (meta.orientation ?? 1) > 1;
  if (!turned && longEdge <= MAX_WIDTH && (meta.height ?? 0) <= (meta.width ?? 0) * LONG_RATIO) {
    return [{ data, mimetype }];
  }

  // 자르기 전에 EXIF 방향을 먼저 적용한다 — 안 그러면 누운 채로 잘린다
  const { data: upright, info } = await sharp(data)
    .rotate()
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  if (height <= width * LONG_RATIO) return [{ data: upright, mimetype: 'image/png' }];

  // 경계에 걸린 줄이 어느 한쪽에는 온전히 나오도록 겹쳐 자른다
  const overlap = Math.max(100, Math.round(width * 0.08));
  const pieceHeight = Math.max(
    MIN_PIECE_HEIGHT,
    Math.round(width * PIECE_RATIO),
    Math.ceil((height - overlap) / MAX_PIECES) + overlap,
  );
  const pieces: ImagePiece[] = [];
  for (let top = 0; ; top += pieceHeight - overlap) {
    const body = await sharp(upright)
      .extract({ left: 0, top, width, height: Math.min(pieceHeight, height - top) })
      .png()
      .toBuffer();
    pieces.push({ data: body, mimetype: 'image/png' });
    if (top + pieceHeight >= height) return pieces;
  }
}
