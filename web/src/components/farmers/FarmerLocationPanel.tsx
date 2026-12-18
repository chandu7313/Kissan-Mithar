import React, { useCallback, useEffect, useState } from 'react';
import { History, MapPin, Pencil } from 'lucide-react';
import { apiClient } from '../../api/client.js';
import { Badge, Button, Field, Input, Select, Textarea, errorMessage, useToast } from '../ui/index.js';

/**
 * The farmer's own location (where they registered — their farms keep their own places), with
 * staff editing from the official lists (farmers.edit, reason required) and the change history.
 */

interface Place {
  id: string;
  name: string;
}
interface LocationChange {
  id: string;
  changedById: string;
  changedByRole: 'FARMER' | 'STAFF';
  reason: string | null;
  before: Record<string, any>;
  after: Record<string, any>;
  createdAt: string;
}

const SOURCE: Record<string, string> = { GPS: 'Phone GPS, confirmed by farmer', MANUAL: 'Chosen by farmer', STAFF: 'Set by staff' };
const placeLine = (l: Record<string, any>) => [l.village, l.mandal, l.district, l.state].filter(Boolean).join(', ') || '—';

export const FarmerLocationPanel: React.FC<{ farmer: Record<string, any>; canEdit: boolean; onChanged: () => void }> = ({ farmer, canEdit, onChanged }) => {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<LocationChange[] | null>(null);
  const [districts, setDistricts] = useState<Place[]>([]);
  const [mandals, setMandals] = useState<Place[]>([]);
  const [villages, setVillages] = useState<Place[]>([]);
  const [districtId, setDistrictId] = useState('');
  const [mandalId, setMandalId] = useState('');
  const [villageId, setVillageId] = useState('');
  const [villageName, setVillageName] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const r = await apiClient.get(`/farmers/${farmer.id}/location-history`);
      setHistory(r.data?.data ?? []);
    } catch {
      setHistory([]);
    }
  }, [farmer.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const startEdit = async () => {
    setEditing(true);
    setReason('');
    setVillageName('');
    setDistrictId(farmer.districtId ?? '');
    setMandalId(farmer.mandalId ?? '');
    setVillageId(farmer.villageId ?? '');
    try {
      const r = await apiClient.get('/geo/districts');
      setDistricts(r.data?.data ?? []);
    } catch (err) {
      toast.error('Could not load districts', errorMessage(err));
    }
  };

  useEffect(() => {
    if (!editing || !districtId) return setMandals([]);
    apiClient.get('/geo/mandals', { params: { districtId } }).then((r) => setMandals(r.data?.data ?? []), () => setMandals([]));
  }, [editing, districtId]);

  useEffect(() => {
    if (!editing || !mandalId) return setVillages([]);
    apiClient.get('/geo/villages', { params: { mandalId } }).then((r) => setVillages(r.data?.data ?? []), () => setVillages([]));
  }, [editing, mandalId]);

  const save = async () => {
    setSaving(true);
    try {
      const body =
        villageId && villageId !== '__other'
          ? { villageId }
          : mandalId
            ? { mandalId, villageName: villageName.trim() || null }
            : { districtId };
      await apiClient.put(`/farmers/${farmer.id}/location`, { ...body, reason: reason.trim() });
      toast.success('Location updated', 'The change is recorded in the history.');
      setEditing(false);
      onChanged();
      void loadHistory();
    } catch (err) {
      toast.error('Could not update location', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const hasPoint = typeof farmer.latitude === 'number' && typeof farmer.longitude === 'number';
  const canSave = Boolean(districtId) && reason.trim().length >= 3 && !(villageId === '__other' && villageName.trim().length < 2);

  return (
    <section style={{ marginTop: '1.25rem' }} aria-label="Farmer location">
      <div className="ui-row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
        <h4 style={{ margin: 0, display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <MapPin size={16} /> Farmer location
        </h4>
        {canEdit && !editing && (
          <Button size="sm" variant="secondary" icon={Pencil} onClick={() => void startEdit()}>
            Change location
          </Button>
        )}
      </div>
      <dl className="ui-dl">
        <dt>Place</dt>
        <dd>{placeLine(farmer)}</dd>
        <dt>Status</dt>
        <dd>
          {farmer.locationStatus ? (
            <Badge tone={farmer.locationStatus === 'VILLAGE' ? 'success' : farmer.locationStatus === 'UNLISTED' ? 'warning' : 'info'}>
              {farmer.locationStatus === 'UNLISTED' ? 'Outside our district lists' : `Known to ${farmer.locationStatus.toLowerCase()} level`}
            </Badge>
          ) : (
            'Not confirmed yet'
          )}
        </dd>
        <dt>Source</dt>
        <dd>{SOURCE[farmer.locationSource] ?? '—'}</dd>
        {hasPoint && (
          <>
            <dt>GPS</dt>
            <dd>
              <a href={`https://www.google.com/maps?q=${farmer.latitude},${farmer.longitude}`} target="_blank" rel="noreferrer">
                Open map
              </a>
              {farmer.locationAccuracyM ? ` (±${Math.round(farmer.locationAccuracyM)} m)` : ''}
            </dd>
          </>
        )}
        {farmer.pinCode && (
          <>
            <dt>PIN</dt>
            <dd>{farmer.pinCode}</dd>
          </>
        )}
      </dl>

      {editing && (
        <div className="ui-form-grid" style={{ marginTop: '0.75rem' }}>
          <Field label="District" required htmlFor="loc-district">
            <Select id="loc-district" value={districtId} onChange={(e) => { setDistrictId(e.target.value); setMandalId(''); setVillageId(''); }}>
              <option value="">Choose district</option>
              {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <Field label="Mandal" htmlFor="loc-mandal">
            <Select id="loc-mandal" value={mandalId} disabled={!districtId} onChange={(e) => { setMandalId(e.target.value); setVillageId(''); }}>
              <option value="">Choose mandal</option>
              {mandals.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="Village" htmlFor="loc-village">
            <Select id="loc-village" value={villageId} disabled={!mandalId} onChange={(e) => setVillageId(e.target.value)}>
              <option value="">Choose village</option>
              {villages.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              <option value="__other">Not in the list…</option>
            </Select>
          </Field>
          {villageId === '__other' && (
            <Field label="Village name (as the farmer says it)" required htmlFor="loc-village-name">
              <Input id="loc-village-name" value={villageName} onChange={(e) => setVillageName(e.target.value)} />
            </Field>
          )}
          <Field label="Reason for the change" required hint="Recorded with your name in the history" htmlFor="loc-reason">
            <Textarea id="loc-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Farmer called the helpline: moved to Jadcherla" />
          </Field>
          <div className="ui-row" style={{ gap: '0.5rem' }}>
            <Button variant="primary" loading={saving} disabled={!canSave} onClick={() => void save()}>Save location</Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      )}

      <h5 style={{ margin: '1rem 0 0.4rem', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
        <History size={14} /> Location history
      </h5>
      {history === null ? (
        <div style={{ opacity: 0.7 }}>Loading…</div>
      ) : history.length === 0 ? (
        <div style={{ opacity: 0.7 }}>No changes recorded.</div>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
          {history.map((h) => (
            <li key={h.id} style={{ fontSize: '0.85rem', borderLeft: '3px solid var(--border-subtle, #ddd)', paddingLeft: '0.6rem' }}>
              <div>
                <strong>{new Date(h.createdAt).toLocaleString()}</strong> · {h.changedByRole === 'FARMER' ? 'Farmer (app)' : `Staff ${h.changedById}`}
              </div>
              <div>{placeLine(h.before)} → {placeLine(h.after)}</div>
              {h.reason && <div style={{ opacity: 0.8 }}>Reason: {h.reason}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
