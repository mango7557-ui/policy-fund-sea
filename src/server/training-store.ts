import fs from "node:fs";
import path from "node:path";
import {randomUUID} from 'node:crypto';
import { EMPTY_TRAINING, parseTrainingStore, TrainingStore } from "../engines/training";

const file = () => path.resolve(process.env.TRAINING_DATA_FILE || path.join(process.env.BAREUN_DATA_DIR || path.join(process.cwd(), ".data"), "training.json"));
export function readTraining(): TrainingStore {
  const target = file();
  if (!fs.existsSync(target)) return EMPTY_TRAINING;
  return parseTrainingStore(JSON.parse(fs.readFileSync(target, "utf8")));
}
export function writeTraining(input: unknown): TrainingStore {
  const next = parseTrainingStore(input);
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const lock=target+'.lock';let fd:number;
  try{fd=fs.openSync(lock,'wx',0o600);}catch{throw Error('CONFLICT');}
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    const current = readTraining();
    if (next.revision !== current.revision) throw new Error("CONFLICT");
    const saved = { ...next, revision: current.revision + 1 };
    fs.writeFileSync(temporary, JSON.stringify(saved, null, 2), { mode: 0o600 });
    if(fs.existsSync(target))fs.copyFileSync(target,target+'.previous');
    fs.renameSync(temporary, target);
    return saved;
  }finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);fs.closeSync(fd);fs.unlinkSync(lock);}
}
