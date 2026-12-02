import { useEffect, useState } from 'react';
import { Save, AlertTriangle } from 'lucide-react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Modal } from '../../components/Modal.jsx';
import { Button, Field, Alert } from '../../components/ui.jsx';
import { CATEGORIES, CLEARANCES } from '../../utils/format.js';

const EMPTY = { name: '', tag: 'NUST-SEECS-EQ-', category: CATEGORIES[0], totalQty: 1, clearance: 'Open', specs: '' };

/** Add or edit an asset. The lab is never sent: the server uses the instructor's own lab. */
export function EquipmentFormModal({ open, item, labName, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(item ? { name: item.name, tag: item.tag, category: item.category, totalQty: item.totalQty, clearance: item.clearance, specs: item.specs } : EMPTY);
  }, [open, item]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fe = error?.fields ?? {};

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, totalQty: Number(form.totalQty) };
      const { data } = item ? await api.put(`/equipment/${item._id}`, body) : await api.post('/equipment', body);
      toast.success(`${data.tag} ${item ? 'updated' : 'added to'} ${item ? '' : labName}`.trim() + '.');
      onSaved(data);
    } catch (err) {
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
      {error && !Object.keys(fe).length && <Alert tone="danger" icon={AlertTriangle} title="Not saved">{error.message}</Alert>}
      <form id="equipment-form" className="stack" onSubmit={submit}>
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
