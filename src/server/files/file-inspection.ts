import "server-only";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import sharp from "sharp";
// Keep native package resolution in Node; bundled require.resolve becomes numeric module IDs.
const fileProcessorRequire = createRequire(join(process.cwd(), "package.json"));
function processorModule(name: string): string {
  return fileProcessorRequire.resolve(name);
}
export type FileMime =
  "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
export const FILE_LIMITS = {
  pdfBytes: 15 * 1024 * 1024,
  imageBytes: 12 * 1024 * 1024,
  pixels: 40_000_000,
  dimension: 2048,
  timeoutMs: 10_000,
} as const;
export class FileValidationError extends Error {
  constructor(code: string) {
    super(code);
    this.name = "FileValidationError";
  }
}
const childSource = String.raw`
const fs=require('node:fs');
(async()=>{
 const [mode,mime,sharpPath,pdfPath]=process.argv.slice(1);
 const bytes=fs.readFileSync(0);
 if(mime==='application/pdf'){
  if(!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.subarray(0,16).toString('latin1')))throw Error('INVALID_PDF_HEADER');
  const tail=bytes.subarray(Math.max(0,bytes.length-1024)).toString('latin1');
  const match=/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if(!match)throw Error('INVALID_PDF_TRAILER');
  const offset=Number(match[1]);
  if(!Number.isSafeInteger(offset)||offset<=0||offset>=bytes.length||! /^(?:xref\b|\d+\s+\d+\s+obj\b)/.test(bytes.subarray(offset,offset+64).toString('latin1')))throw Error('INVALID_PDF_XREF');
  const decodeNames=s=>s.replace(/#([0-9a-fA-F]{2})/g,(_,h)=>String.fromCharCode(parseInt(h,16)));
  // Cantoo2.11.1 decodes names in both parseName and PDFName.of. Match both passes.
  const names=decodeNames(decodeNames(bytes.toString('latin1')));
  if(/\/(?:ObjStm|XRef)\b/i.test(names)||!/^xref\b/.test(bytes.subarray(offset,offset+16).toString('latin1')))throw Error('UNSUPPORTED_COMPRESSED_PDF_STRUCTURE');
  const {PDFDocument,PDFDict,PDFArray,PDFStream,PDFName}=require(pdfPath);
  const pdf=await PDFDocument.load(bytes,{ignoreEncryption:false,throwOnInvalidObject:true,updateMetadata:false});
  if(pdf.isEncrypted||pdf.getPageCount()<1)throw Error('INVALID_PDF_DOCUMENT');
  const forbidden=new Set(['JavaScript','JS','OpenAction','AA','EmbeddedFiles','Launch','RichMedia','XFA']);
  const pending=pdf.context.enumerateIndirectObjects().map(([,object])=>object),visited=new Set();
  let inspected=0;
  while(pending.length){
   const object=pending.pop();
   if(visited.has(object))continue;
   visited.add(object);
   if(++inspected>100000)throw Error('PDF_OBJECT_LIMIT');
   if(object instanceof PDFDict){
    for(const [key,value] of object.entries()){
     const action=key.decodeText()==='S'?pdf.context.lookup(value):undefined;
     if(forbidden.has(key.decodeText())||(action instanceof PDFName&&forbidden.has(action.decodeText())))throw Error('UNSUPPORTED_PDF_CONTENT');
     pending.push(value);
    }
   }else if(object instanceof PDFArray){
    pending.push(...object.asArray());
   }else if(object instanceof PDFStream){
    pending.push(object.dict);
   }
  }
  for(const page of pdf.getPages()){const {width,height}=page.getSize();if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw Error('INVALID_PDF_PAGE');}
  process.stdout.write(bytes);return;
 }
 const magic=mime==='image/jpeg'?bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
 if(!magic)throw Error('INVALID_IMAGE_SIGNATURE');
 const sharp=require(sharpPath);sharp.block({operation:['VipsForeignLoadSvg','VipsForeignLoadPdf']});sharp.cache(false);sharp.concurrency(1);
 const input=sharp(bytes,{limitInputPixels:40000000,failOn:'warning',animated:false,sequentialRead:true});
 const metadata=await input.metadata();
 const detected={jpeg:'image/jpeg',png:'image/png',webp:'image/webp'}[metadata.format];
 if(detected!==mime||!metadata.width||!metadata.height||(metadata.pages||1)!==1||metadata.width*metadata.height>40000000)throw Error('INVALID_IMAGE');
 if(mode==='validate'&&(Math.max(metadata.width,metadata.height)>2048||metadata.exif||metadata.icc||metadata.xmp||metadata.iptc||metadata.orientation!==undefined))throw Error('IMAGE_REQUIRES_NORMALIZATION');
 const normalized=await input.rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true}).timeout({seconds:9}).toFormat(metadata.format).toBuffer();
 process.stdout.write(mode==='normalize'?normalized:bytes);
})().catch(error=>{process.stderr.write(error?.message==='UNSUPPORTED_COMPRESSED_PDF_STRUCTURE'?'UNSUPPORTED_PDF_STRUCTURE':'INVALID_FILE_CONTENT');process.exitCode=1;});
`;
let active = 0;
async function processFile(
  bytes: Buffer,
  mime: FileMime,
  mode: "validate" | "normalize",
  timeoutMs: number,
): Promise<Buffer> {
  // A real external import preserves sharp's transitive native dependency closure in Next traces.
  if (!sharp.versions.vips)
    throw new FileValidationError("FILE_PROCESSING_UNAVAILABLE");
  if (
    !bytes.length ||
    bytes.length >
      (mime === "application/pdf"
        ? FILE_LIMITS.pdfBytes
        : FILE_LIMITS.imageBytes)
  )
    throw new FileValidationError("FILE_SIZE_LIMIT");
  if (
    !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(mime)
  )
    throw new FileValidationError("UNSUPPORTED_FILE_TYPE");
  if (active >= 2) throw new FileValidationError("FILE_PROCESSOR_BUSY");
  active++;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          "--max-old-space-size=128",
          "--input-type=commonjs",
          "-e",
          childSource,
          mode,
          mime,
          processorModule("sharp"),
          processorModule("@cantoo/pdf-lib"),
        ],
        {
          windowsHide: true,
          env: {
            NODE_ENV: "production",
            SystemRoot: process.env.SystemRoot,
            PATH: process.env.PATH,
            TEMP: process.env.TEMP,
            TMP: process.env.TMP,
          },
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      const chunks: Buffer[] = [];
      let size = 0,
        failure: string | undefined;
      const fail = (code: string) => {
        if (!failure) {
          failure = code;
          child.kill("SIGKILL");
        }
      };
      const timer = setTimeout(
        () => fail("FILE_PROCESSING_TIMEOUT"),
        Math.min(FILE_LIMITS.timeoutMs, Math.max(1, timeoutMs)),
      );
      child.stdout.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > FILE_LIMITS.pdfBytes) fail("FILE_SIZE_LIMIT");
        else chunks.push(chunk);
      });
      let diagnostic = "";
      child.stderr.on("data", (chunk: Buffer) => {
        if (diagnostic.length < 128)
          diagnostic += chunk
            .toString("utf8")
            .slice(0, 128 - diagnostic.length);
      });
      child.stdin.on("error", () => {});
      child.on("error", () => fail("FILE_PROCESSING_UNAVAILABLE"));
      child.on("close", (code) => {
        clearTimeout(timer);
        if (failure) {
          reject(new FileValidationError(failure));
          return;
        }
        if (code !== 0 || !size)
          reject(
            new FileValidationError(
              diagnostic === "UNSUPPORTED_PDF_STRUCTURE"
                ? diagnostic
                : "INVALID_FILE_CONTENT",
            ),
          );
        else resolve(Buffer.concat(chunks));
      });
      child.stdin.end(bytes);
    });
  } finally {
    active--;
  }
}
export async function normalizeUpload(
  bytes: Buffer,
  mime: FileMime,
): Promise<Buffer> {
  return processFile(bytes, mime, "normalize", FILE_LIMITS.timeoutMs);
}
export async function inspectStoredBytes(
  bytes: Buffer,
  mime: FileMime,
  timeoutMs: number = FILE_LIMITS.timeoutMs,
) {
  await processFile(bytes, mime, "validate", timeoutMs);
  return {
    detectedMime: mime,
    actualBytes: BigInt(bytes.length),
    checksumSha256: createHash("sha256").update(bytes).digest(),
  };
}
