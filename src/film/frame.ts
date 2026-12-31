/** Steps per second of the planned camera path. The exported video can have more frames. */
export const FPS = 30;

interface TextLine {
  y: number;
  size: number;
}

/** Size of the video in pixels and where everything stands in it. Text is centred on the width. */
export interface Format {
  width: number;
  height: number;
  /** The part kept clear of titles, where routes should stay. */
  stage: { centerY: number; width: number; height: number };
  /** Where all routes stand at the end, above the closing card. */
  overview: Format['stage'];
  /** Place names stay between these heights. */
  labels: { top: number; bottom: number };
  distance: TextLine;
  date: TextLine;
  title: TextLine;
  tripDistance: TextLine;
  maker: TextLine;
  /** The app's address and its author. */
  signature: TextLine;
  /** The closing card; `y` is its lower edge. */
  recap: TextLine;
  credits: { size: number; lines: [number, number] };
  /** `bottom` is the last line of a text that grows upwards, the others are the first line. */
  captions: { top: TextLine; middle: TextLine; bottom: TextLine };
}

const portrait: Format = {
  width: 1080,
  height: 1920,
  stage: { centerY: 1080, width: 890, height: 960 },
  overview: { centerY: 1025, width: 890, height: 850 },
  labels: { top: 545, bottom: 1610 },
  distance: { y: 322, size: 128 },
  date: { y: 410, size: 46 },
  title: { y: 477, size: 30 },
  tripDistance: { y: 1682, size: 62 },
  maker: { y: 1750, size: 28 },
  signature: { y: 1792, size: 21 },
  recap: { y: 1712, size: 38 },
  credits: { size: 15, lines: [1834, 1858] },
  captions: { top: { y: 590, size: 46 }, middle: { y: 980, size: 60 }, bottom: { y: 1580, size: 46 } },
};

const square: Format = {
  width: 1080,
  height: 1080,
  stage: { centerY: 590, width: 890, height: 540 },
  overview: { centerY: 495, width: 890, height: 480 },
  labels: { top: 270, bottom: 865 },
  distance: { y: 122, size: 88 },
  date: { y: 176, size: 34 },
  title: { y: 220, size: 24 },
  tripDistance: { y: 928, size: 44 },
  maker: { y: 970, size: 24 },
  signature: { y: 1003, size: 18 },
  recap: { y: 940, size: 28 },
  credits: { size: 13, lines: [1034, 1054] },
  captions: { top: { y: 285, size: 38 }, middle: { y: 580, size: 48 }, bottom: { y: 865, size: 38 } },
};

export const FORMATS = {
  portrait,
  square,
  landscape: { ...square, width: 1920, stage: { ...square.stage, width: 1600 }, overview: { ...square.overview, width: 1600 } },
};
export type FormatName = keyof typeof FORMATS;
