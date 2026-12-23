import mongoose from 'mongoose';

/** Atomic sequence generator (replaces SQLite AUTOINCREMENT for human-readable pass refs). */
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });

export const Counter = mongoose.model('Counter', counterSchema);

export async function nextSeq(name, session) {
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true, session },
  );
  return doc.seq;
}
