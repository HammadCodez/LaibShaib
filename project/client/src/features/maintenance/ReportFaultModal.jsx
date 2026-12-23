import { useEffect, useState } from 'react';
import { Wrench } from 'lucide-react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Modal } from '../../components/Modal.jsx';
import { Button, Field } from '../../components/ui.jsx';
import { plural } from '../../utils/format.js';

const KINDS = [['Damage', 'Damage or fault'], ['Calibration', 'Calibration'], ['Service', 'Routine service']];
const EMPTY = { kind: 'Damage', units: 1, description: '' };

/** Takes some units of one asset out of service. The rest stay bookable. */
export function ReportFaultModal({ item, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm(EMPTY); setError(null); }, [item]);

  const working = item ? item.totalQty - item.outOfServiceQty : 0;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data, meta } = await api.post('/maintenance', { ...form, units: Number(form.units), equipmentId: item._id });
      const risk = meta.bookingsAtRisk.length;
      toast.success(`${data.ref} opened.${risk ? ` ${plural(risk, 'student')} warned that a booking may be affected.` : ''}`);
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const fe = error?.fields ?? {};

  return (
    <Modal
      open={Boolean(item)}
      onClose={onClose}
      busy={busy}
      title="Take units out of service"
      subtitle={item ? `${item.name} · ${working} of ${item.totalQty} working` : ''}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="fault-form" icon={Wrench} loading={busy}>Open ticket</Button>
        </>
      )}
    >
      <form id="fault-form" className="stack" onSubmit={submit}>
        <div className="form-row">
          <Field label="Reason" required error={fe.kind}>
            <select className="input" value={form.kind} onChange={set('kind')}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </Field>
          <Field label="Units" required error={fe.units} hint="Units on the shelf only">
            <input type="number" className="input" min={1} max={Math.max(1, working)} value={form.units} onChange={set('units')} />
          </Field>
        </div>
        <Field label="What is wrong" required error={fe.description} hint="5–300 characters">
          <textarea className="input" rows={3} minLength={5} maxLength={300} value={form.description} onChange={set('description')} placeholder="e.g. Channel 2 input is dead" />
        </Field>
        {error && !Object.keys(fe).length && <p className="field__error" role="alert">{error.message}</p>}
      </form>
    </Modal>
  );
}
