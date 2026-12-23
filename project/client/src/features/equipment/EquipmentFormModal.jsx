import { useEffect, useRef, useState } from 'react';
import { Save, AlertTriangle, ImagePlus, Trash2, RefreshCw } from 'lucide-react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Modal } from '../../components/Modal.jsx';
import { Button, Field, Alert } from '../../components/ui.jsx';
import { CATEGORIES, CLEARANCES } from '../../utils/format.js';
import { prepareImage } from '../../utils/image.js';
import { EquipmentMedia } from './EquipmentMedia.jsx';

const EMPTY = { name: '', tag: 'NUST-SEECS-EQ-', category: CATEGORIES[0], totalQty: 1, clearance: 'Open', specs: '' };
const KEEP = { mode: 'keep', dataUrl: null };

/** Add or edit an asset, with an optional product photo. The lab is never sent: the server uses the instructor's own lab. */
export function EquipmentFormModal({ open, item, labName, onClose, onSaved }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [form, setForm] = useState(EMPTY);
  const [photo, setPhoto] = useState(KEEP); // keep | set (dataUrl) | remove
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPhoto(KEEP);
    setPhotoError(null);
    setForm(item ? { name: item.name, tag: item.tag, category: item.category, totalQty: item.totalQty, clearance: item.clearance, specs: item.specs } : EMPTY);
  }, [open, item]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fe = error?.fields ?? {};
  const currentSrc = photo.mode === 'set' ? photo.dataUrl : photo.mode === 'remove' ? null : item?.imageUrl ?? null;

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      setPhoto({ mode: 'set', dataUrl: await prepareImage(file) });
    } catch (err) {
      setPhotoError(err.message);
    } finally {
      setPhotoBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, totalQty: Number(form.totalQty) };
      let { data } = item ? await api.put(`/equipment/${item._id}`, body) : await api.post('/equipment', body);
      if (photo.mode === 'set') ({ data } = await api.put(`/equipment/${data._id}/image`, { image: photo.dataUrl }));
      if (photo.mode === 'remove' && item?.imageUrl) { await api.del(`/equipment/${data._id}/image`); data = { ...data, imageUrl: null }; }
      toast.success(`${data.tag} ${item ? 'updated' : 'added to'} ${item ? '' : labName}`.trim() + '.');
      onSaved(data);
    } catch (err) {
      if (err.fields?.image) setPhotoError(err.fields.image);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title={item ? 'Edit equipment' : 'Add equipment'}
      subtitle={item ? item.tag : `Registers the asset in ${labName}`}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="equipment-form" icon={Save} loading={busy}>{item ? 'Save changes' : 'Add equipment'}</Button>
        </>
      )}
    >
      {error && !Object.keys(fe).length && !error.fields?.image && <Alert tone="danger" icon={AlertTriangle} title="Not saved">{error.message}</Alert>}
      <form id="equipment-form" className="stack" onSubmit={submit}>
        <div className="photo-field">
          <EquipmentMedia item={{ ...item, ...form, imageUrl: null }} src={currentSrc} size="form" />
          <div className="photo-field__side">
            <p className="field__label" id="photo-label">Product photo <span className="muted small">(optional)</span></p>
            <p className="field__hint">JPEG, PNG or WebP. Resized in your browser to fit 1 MB. Without a photo, the category tile is shown.</p>
            <div className="btn-row">
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} aria-labelledby="photo-label" tabIndex={-1} />
              <Button variant="secondary" size="sm" icon={currentSrc ? RefreshCw : ImagePlus} loading={photoBusy} onClick={() => fileRef.current?.click()}>
                {currentSrc ? 'Replace photo' : 'Add photo'}
              </Button>
              {currentSrc && <Button variant="danger-ghost" size="sm" icon={Trash2} onClick={() => setPhoto(item?.imageUrl ? { mode: 'remove', dataUrl: null } : KEEP)}>Remove</Button>}
            </div>
            {photoError && <p className="field__error" role="alert">{photoError}</p>}
          </div>
        </div>
        <Field label="Equipment name and model" required error={fe.name}>
          <input className="input" value={form.name} onChange={set('name')} minLength={3} maxLength={150} />
        </Field>
        <div className="form-row">
          <Field label="Asset tag" required error={fe.tag} hint="Format NUST-SEECS-EQ-009">
            <input className="input mono" value={form.tag} onChange={set('tag')} pattern="^NUST-[A-Z]+-EQ-[0-9]{3}$" maxLength={30} />
          </Field>
          <Field label="Total units" required error={fe.totalQty} hint={item ? `${item.totalQty - item.availableQty} unit(s) currently booked` : '1 to 50'}>
            <input type="number" className="input" value={form.totalQty} onChange={set('totalQty')} min={1} max={50} step={1} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Category" required error={fe.category}>
            <select className="input" value={form.category} onChange={set('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
          </Field>
          <Field label="Access clearance" required error={fe.clearance} hint="FYP/Research needs your approval for every booking">
            <select className="input" value={form.clearance} onChange={set('clearance')}>{CLEARANCES.map((c) => <option key={c}>{c}</option>)}</select>
          </Field>
        </div>
        <Field label="Technical specifications" required error={fe.specs}>
          <textarea className="input" rows={4} value={form.specs} onChange={set('specs')} minLength={10} maxLength={500} />
        </Field>
      </form>
    </Modal>
  );
}
