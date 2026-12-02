// Types for the parts of UTIF.js (photopea's TIFF decoder) that we use.
declare module "utif" {
  interface IFD {
    [tag: string]: unknown;
    /** Image width (tag 256) and height (tag 257). */
    t256?: number[];
    t257?: number[];
    width?: number;
    height?: number;
  }
  const UTIF: {
    decode(buffer: ArrayBuffer): IFD[];
    decodeImage(buffer: ArrayBuffer, ifd: IFD, ifds?: IFD[]): void;
    toRGBA8(ifd: IFD): Uint8Array;
  };
  export default UTIF;
}
