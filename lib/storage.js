/** Tempat menyimpan berkas. Di Vercel hanya folder sementara yang bisa ditulis, dan isinya bisa hilang kapan saja. */
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const isServerless = Boolean(process.env.VERCEL);

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRATCH = path.join(os.tmpdir(), 'jurnallens');

export const CACHE_DIR = isServerless ? path.join(SCRATCH, 'cache') : path.join(ROOT, '.cache');
export const DATA_DIR = process.env.DATA_DIR || (isServerless ? path.join(SCRATCH, 'data') : path.join(ROOT, 'data'));
