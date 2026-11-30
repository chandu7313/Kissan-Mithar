import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, ClipboardPlus, LifeBuoy, PhoneOff, Tractor } from 'lucide-react';
import { OpsApi, Row } from '../../api/districtOps.api.js';
import { useAccess } from '../../context/AccessContext.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';
import {
  Badge,
  Button,
  errorMessage,
  Field,
  formatINR,
  humanize,
  Input,
  Modal,
  Select,
  SideDrawer,
  StatusBadge,
  Textarea,
  useToast,
} from '../ui/index.js';
import { ActivityList, dateOnly, DemoTag, KV, Place, Section, StatusActions, useMasterValues } from './shared.js';

export type Kind = 'farmer' | 'advisory' | 'visit' | 'ticket' | 'soil' | 'cycle' | 'labour' | 'booking' | 'recommendation' | 'procurement';
export interface Open {
  kind: Kind;
  id: string;
  row?: Row;
}

const SoilParams: React.FC<{ t: Row }> = ({ t }) => (
  <div className="km-soil-grid">
    {(
      [
        ['pH', t.ph, ''], ['EC', t.ecDsM, 'dS/m'], ['Organic carbon', t.organicCarbonPct, '%'], ['Available N', t.nitrogenKgHa, 'kg/ha'],
        ['Available P', t.phosphorusKgHa, 'kg/ha'], ['Available K', t.potassiumKgHa, 'kg/ha'], ['Sulphur', t.sulphurPpm, 'ppm'], ['Zinc', t.zincPpm, 'ppm'],
        ['Iron', t.ironPpm, 'ppm'], ['Boron', t.boronPpm, 'ppm'], ['Manganese', t.manganesePpm, 'ppm'], ['Copper', t.copperPpm, 'ppm'],
      ] as Array<[string, number | null, string]>
    ).map(([k, v, u]) => (
      <div key={k} className="km-soil-cell">
        <span>{k}</span>
        <strong>{v ?? '—'}</strong>
        <em>{u}</em>
      </div>
    ))}
  </div>
);

/** Shared mutation helper: run, toast, refresh. */
function useAct(onChanged: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onChanged();
    } catch (e) {
      toast.error('Action not allowed', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

// ---------------------------------------------------------------------------
// Farmer 360
// ---------------------------------------------------------------------------

const FarmerBody: React.FC<{ id: string; onOpen: (o: Open) => void; onChanged: () => void }> = ({ id, onOpen, onChanged }) => {
  const { can } = useAccess();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<null | 'advisory' | 'visit' | 'ticket' | 'booking'>(null);
  const load = useCallback(() => {
    OpsApi.farmerOverview(id).then(setD).catch((e) => setErr(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);
  if (err) return <p className="km-error">{err}</p>;
  if (!d) return <p className="km-muted">Loading farmer profile…</p>;
  const f = d.farmer;
  const synthetic = f.dataEnvironment !== 'PRODUCTION';
  const refresh = () => {
    load();
    onChanged();
  };
  return (
    <>
      {synthetic && (
        <div className="km-demo-inline">
          <PhoneOff size={14} aria-hidden /> Synthetic demo farmer — calling, SMS, payments and external bookings are disabled.
        </div>
      )}
      <Section title="Profile">
        <KV
          items={[
            ['Farmer ID', <code key="c">{f.farmerCode ?? f.id}</code>],
            ['Location', `${f.villageName ?? '—'}, ${f.mandalName ?? '—'} mandal, ${f.districtName ?? '—'}`],
            ['Total land', `${d.totals.landAcres} acres across ${d.totals.farms} farm(s)`],
            ['Language', f.languageCode === 'te' ? 'Telugu (తెలుగు)' : f.languageCode === 'kn' ? 'Kannada' : f.languageCode === 'hi' ? 'Hindi' : 'English'],
            ['Preferred channel', humanize(f.preferredChannel)],
            ['Irrigation', humanize(f.irrigationType)],
            ['Registration', <StatusBadge key="r" status={f.registrationStatus ?? 'REGISTERED'} />],
            ['Verification', <StatusBadge key="v" status={f.verificationStatus ?? 'UNVERIFIED'} />],
            ['Registered', dateOnly(f.createdAt)],
          ]}
        />
        <div className="ui-row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {can('service_requests.create') && <Button size="sm" icon={ClipboardPlus} onClick={() => setForm('advisory')}>New advisory case</Button>}
          {can('field_visits.create') && <Button size="sm" icon={CalendarPlus} onClick={() => setForm('visit')}>Schedule visit</Button>}
          {can('support.create') && <Button size="sm" icon={LifeBuoy} onClick={() => setForm('ticket')}>Log support ticket</Button>}
          {can('field_services.create') && <Button size="sm" icon={Tractor} onClick={() => setForm('booking')}>Book machinery</Button>}
        </div>
      </Section>

      <Section title={`Farms & crop cycles (${d.farms.length})`}>
        {d.farms.map((farm: any) => (
          <div key={farm.id} className="km-farm-card">
            <div className="km-farm-card__head">
              <strong>{farm.code}</strong> · {farm.name} · {farm.areaAcres} ac · {humanize(farm.soilType)} · {humanize(farm.irrigationType)}
            </div>
            <ul className="km-linklist">
              {farm.cropCycles.map((c: any) => (
                <li key={c.id}>
                  <button className="km-link" onClick={() => onOpen({ kind: 'cycle', id: c.id, row: { ...c, farm } })}>
                    {c.crop.name} · {humanize(c.season)} {c.year} · {c.areaAcres} ac
                  </button>
                  <span className="km-muted"> {humanize(c.growthStage)} </span>
                  <StatusBadge status={c.status} />
                </li>
              ))}
              {farm.soilTests.map((t: any) => (
                <li key={t.id}>
                  <button className="km-link" onClick={() => onOpen({ kind: 'soil', id: t.id, row: { ...t, farm } })}>
                    Soil {t.code} · tested {dateOnly(t.testedAt)}
                  </button>{' '}
                  <StatusBadge status={t.reviewStatus} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      {[
        ['Advisory cases', d.advisoryCases, 'advisory', (r: Row) => `${r.code} · ${r.subject}`, (r: Row) => r.status],
        ['Recommendations', d.recommendations, 'recommendation', (r: Row) => `${r.code} · ${humanize(r.recommendationType)}`, (r: Row) => r.approvalStatus],
        ['Field visits', d.fieldVisits, 'visit', (r: Row) => `${r.code} · ${dateOnly(r.scheduledDate)} · ${r.purpose}`, (r: Row) => r.status],
        ['Labour requests', d.labourRequests, 'labour', (r: Row) => `${r.requestCode ?? r.id.slice(0, 8)} · ${humanize(r.taskType)} · ${r.labourersRequired} workers`, (r: Row) => r.status],
        ['Machinery bookings', d.machineryBookings, 'booking', (r: Row) => `${r.code} · ${r.machineCategory} · ${dateOnly(r.requestedDate)}`, (r: Row) => r.status],
        ['Support tickets', d.supportTickets, 'ticket', (r: Row) => `${r.code} · ${r.subject}`, (r: Row) => r.status],
        ['Procurement requests', d.procurementListings, 'procurement', (r: Row) => `${r.listingCode ?? r.id.slice(0, 8)} · ${r.productName} · ${r.maxQuantity ?? '—'} ${r.quantityUnit ?? ''}`, (r: Row) => r.procurementStage ?? r.status],
      ]
        .filter(([, rows]) => Array.isArray(rows) && (rows as Row[]).length)
        .map(([title, rows, kind, label, st]: any) => (
          <Section key={title} title={`${title} (${rows.length})`}>
            <ul className="km-linklist">
              {rows.map((r: Row) => (
                <li key={r.id}>
                  <button className="km-link" onClick={() => onOpen({ kind, id: r.id, row: r })}>
                    {label(r)}
                  </button>{' '}
                  <StatusBadge status={st(r)} />
                </li>
              ))}
            </ul>
          </Section>
        ))}

      {d.notifications.length > 0 && (
        <Section title="Communication history">
          <ul className="km-linklist">
            {d.notifications.map((n: Row) => (
              <li key={n.id}>
                <strong>{n.title}</strong> <span className="km-muted">— {n.body} · {dateOnly(n.createdAt)}</span>
              </li>
            ))}
          </ul>
          {synthetic && <p className="km-muted">Demo notifications were written to the inbox only; nothing was sent.</p>}
        </Section>
      )}
      <CreateForms farmer={f} farms={d.farms} advisory={d.advisoryCases} form={form} onClose={() => setForm(null)} onCreated={refresh} />
    </>
  );
};

const CreateForms: React.FC<{ farmer: Row; farms: Row[]; advisory: Row[]; form: string | null; onClose: () => void; onCreated: () => void }> = ({
  farmer,
  farms,
  advisory,
  form,
  onClose,
  onCreated,
}) => {
  const mv = useMasterValues();
  const toast = useToast();
  const [v, setV] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setV({ farmId: farms[0]?.id ?? '', priority: 'MEDIUM' }), [form, farms]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const submit = async () => {
    setBusy(true);
    try {
      if (form === 'advisory') {
        const farm = farms.find((x) => x.id === v.farmId);
        const cycle = farm?.cropCycles?.find((c: Row) => ['ACTIVE', 'PLANNED'].includes(c.status));
        await OpsApi.createAdvisory({ farmerId: farmer.id, farmId: v.farmId || null, cropCycleId: cycle?.id ?? null, category: v.category, subject: v.subject, description: v.description, priority: v.priority });
      } else if (form === 'visit') {
        await OpsApi.createVisit({ farmerId: farmer.id, farmId: v.farmId || null, purpose: v.purpose, scheduledDate: v.scheduledDate, advisoryCaseId: v.advisoryCaseId || null });
      } else if (form === 'ticket') {
        await OpsApi.createTicket({ farmerId: farmer.id, category: v.category, subject: v.subject, description: v.description, priority: v.priority, channel: farmer.preferredChannel });
      } else if (form === 'booking') {
        await OpsApi.createBooking({
          farmerId: farmer.id, farmId: v.farmId, machineCategory: v.machineCategory, serviceRequired: v.serviceRequired, requestedDate: v.requestedDate,
          durationValue: v.durationValue ? Number(v.durationValue) : null, durationUnit: v.durationUnit || null,
        });
      }
      toast.success('Saved');
      onClose();
      onCreated();
    } catch (e) {
      toast.error('Could not save', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const today = new Date().toISOString().slice(0, 10);
  const farmSelect = (
    <Field label="Farm" required>
      <Select value={v.farmId ?? ''} onChange={set('farmId')}>
        {farms.map((x) => (
          <option key={x.id} value={x.id}>
            {x.code} — {x.name}
          </option>
        ))}
      </Select>
    </Field>
  );
  const titles: Record<string, string> = { advisory: 'New advisory case', visit: 'Schedule field visit', ticket: 'Log support ticket', booking: 'Book machinery' };
  return (
    <Modal
      open={Boolean(form)}
      onClose={onClose}
      title={form ? titles[form] : ''}
      description={`${farmer.name} (${farmer.farmerCode ?? farmer.id})`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={submit}>Save</Button>
        </>
      }
    >
      <div className="km-form">
        {(form === 'advisory' || form === 'ticket') && (
          <>
            {form === 'advisory' && farmSelect}
            <Field label="Category" required>
              <Select value={v.category ?? ''} onChange={set('category')}>
                <option value="">Choose…</option>
                {(mv[form === 'advisory' ? 'ADVISORY_CATEGORY' : 'SUPPORT_CATEGORY'] ?? []).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Subject" required><Input value={v.subject ?? ''} onChange={set('subject')} maxLength={160} /></Field>
            <Field label="Description"><Textarea rows={3} value={v.description ?? ''} onChange={set('description')} /></Field>
            <Field label="Priority">
              <Select value={v.priority} onChange={set('priority')}>
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => <option key={p} value={p}>{humanize(p)}</option>)}
              </Select>
            </Field>
          </>
        )}
        {form === 'visit' && (
          <>
            {farmSelect}
            <Field label="Purpose" required><Input value={v.purpose ?? ''} onChange={set('purpose')} /></Field>
            <Field label="Scheduled date" required><Input type="date" min={today} value={v.scheduledDate ?? ''} onChange={set('scheduledDate')} /></Field>
            <Field label="Related advisory case">
              <Select value={v.advisoryCaseId ?? ''} onChange={set('advisoryCaseId')}>
                <option value="">None</option>
                {advisory.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.subject}</option>)}
              </Select>
            </Field>
          </>
        )}
        {form === 'booking' && (
          <>
            {farmSelect}
            <Field label="Machine category" required>
              <Select value={v.machineCategory ?? ''} onChange={set('machineCategory')}>
                <option value="">Choose…</option>
                {(mv.MACHINERY_CATEGORY ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </Field>
            <Field label="Service required" required><Input value={v.serviceRequired ?? ''} onChange={set('serviceRequired')} /></Field>
            <Field label="Requested date" required><Input type="date" min={today} value={v.requestedDate ?? ''} onChange={set('requestedDate')} /></Field>
            <div className="ui-row" style={{ gap: 8 }}>
              <Field label="Duration"><Input type="number" min={0} value={v.durationValue ?? ''} onChange={set('durationValue')} /></Field>
              <Field label="Unit">
                <Select value={v.durationUnit ?? ''} onChange={set('durationUnit')}>
                  <option value="">—</option>
                  {['HOURS', 'DAYS', 'ACRES'].map((u) => <option key={u} value={u}>{humanize(u)}</option>)}
                </Select>
              </Field>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Record drawers
// ---------------------------------------------------------------------------

const AdvisoryBody: React.FC<{ id: string; onOpen: (o: Open) => void; onChanged: () => void; experts: Row[] }> = ({ id, onOpen, onChanged, experts }) => {
  const { can } = useAccess();
  const [c, setC] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [review, setReview] = useState({ expertReview: '', recommendedAction: '', supportingReference: '' });
  const load = useCallback(() => {
    OpsApi.advisoryCase(id).then((x) => {
      setC(x);
      setReview({ expertReview: x.expertReview ?? '', recommendedAction: x.recommendedAction ?? '', supportingReference: x.supportingReference ?? '' });
    }).catch((e) => setErr(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);
  const refresh = () => (load(), onChanged());
  const { busy, run } = useAct(refresh);
  if (err) return <p className="km-error">{err}</p>;
  if (!c) return <p className="km-muted">Loading case…</p>;
  return (
    <>
      <Section title="Case">
        <KV
          items={[
            ['Farmer', <button key="f" className="km-link" onClick={() => onOpen({ kind: 'farmer', id: c.farmerId })}>{c.farmer?.name} ({c.farmer?.farmerCode})</button>],
            ['Location', <Place key="p" r={c} />],
            ['Category', humanize(c.category)],
            ['Priority', <StatusBadge key="pr" status={c.priority} />],
            ['Crop cycle', c.cropCycle ? `${c.cropCycle.crop.name} · ${humanize(c.cropCycle.growthStage)}` : null],
            ['Assigned expert', c.assignedExpert?.name ?? 'Unassigned'],
            ['Diagnosis', <Badge key="d" tone={c.diagnosisStatus === 'EXPERT_CONFIRMED' ? 'success' : 'warning'}>{humanize(c.diagnosisStatus)}</Badge>],
            ['Follow-up', dateOnly(c.followUpDate)],
            ['Created', dateOnly(c.createdAt)],
          ]}
        />
        <p className="km-desc">{c.description}</p>
      </Section>
      <Section title="Workflow">
        {can('service_requests.assign') && !['RESOLVED', 'CLOSED'].includes(c.status) && (
          <div className="ui-row" style={{ gap: 8, marginBottom: 10 }}>
            <Select aria-label="Assign expert" defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => OpsApi.assignAdvisory(c.id, e.target.value), 'Expert assigned')}>
              <option value="">{c.assignedExpertId ? 'Reassign expert…' : 'Assign expert…'}</option>
              {experts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} — {x.specialization} ({x.openCases ?? 0} open)
                </option>
              ))}
            </Select>
          </div>
        )}
        {(can('service_requests.update_status') || can('agriculture.edit')) && (
          <StatusActions machine="advisory" status={c.status} busy={busy} onChange={(s) => run(() => OpsApi.advisoryStatus(c.id, { status: s }), `Moved to ${humanize(s)}`)} />
        )}
      </Section>
      {can('agriculture.create') && !['CLOSED'].includes(c.status) && (
        <Section title="Expert review">
          <div className="km-form">
            <Field label="Review / observations" required><Textarea rows={3} value={review.expertReview} onChange={(e) => setReview({ ...review, expertReview: e.target.value })} /></Field>
            <Field label="Recommended action" required hint="No pesticide or fertilizer dose unless taken from a validated source or product label."><Textarea rows={3} value={review.recommendedAction} onChange={(e) => setReview({ ...review, recommendedAction: e.target.value })} /></Field>
            <Field label="Supporting reference"><Input value={review.supportingReference} onChange={(e) => setReview({ ...review, supportingReference: e.target.value })} placeholder="ICAR / SAU / KVK / label reference" /></Field>
            <Button variant="primary" size="sm" loading={busy} onClick={() => run(() => OpsApi.advisoryReview(c.id, { ...review, supportingReference: review.supportingReference || null }), 'Review saved')}>
              Save review
            </Button>
          </div>
        </Section>
      )}
      {(c.fieldVisits.length > 0 || c.recommendations.length > 0) && (
        <Section title="Related records">
          <ul className="km-linklist">
            {c.fieldVisits.map((v: Row) => (
              <li key={v.id}><button className="km-link" onClick={() => onOpen({ kind: 'visit', id: v.id, row: v })}>Visit {v.code} · {dateOnly(v.scheduledDate)}</button> <StatusBadge status={v.status} /></li>
            ))}
            {c.recommendations.map((r: Row) => (
              <li key={r.id}><button className="km-link" onClick={() => onOpen({ kind: 'recommendation', id: r.id, row: r })}>Recommendation {r.code}</button> <StatusBadge status={r.approvalStatus} /></li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="History"><ActivityList entityType="advisory_case" entityId={c.id} preloaded={c.activity} refreshKey={c.updatedAt ? Date.parse(c.updatedAt) : 0} /></Section>
    </>
  );
};

const VisitBody: React.FC<{ id: string; onOpen: (o: Open) => void; onChanged: () => void; experts: Row[] }> = ({ id, onOpen, onChanged, experts }) => {
  const { can } = useAccess();
  const [v, setV] = useState<any>(null);
  const [rep, setRep] = useState<Record<string, any>>({});
  const load = useCallback(() => {
    OpsApi.visit(id).then((x) => {
      setV(x);
      setRep({ observations: x.observations ?? '', cropCondition: x.cropCondition ?? '', farmerRequirements: x.farmerRequirements ?? '', recommendations: x.recommendations ?? '', nextAction: x.nextAction ?? '', actualVisitDate: x.actualVisitDate?.slice(0, 10) ?? '', scheduledDate: '' });
    });
  }, [id]);
  useEffect(load, [load]);
  const refresh = () => (load(), onChanged());
  const { busy, run } = useAct(refresh);
  if (!v) return <p className="km-muted">Loading visit…</p>;
  const changeStatus = (s: string) => {
    const body: Record<string, any> = { status: s };
    if (s === 'COMPLETED') Object.assign(body, { observations: rep.observations, actualVisitDate: rep.actualVisitDate || new Date().toISOString().slice(0, 10) });
    if (s === 'RESCHEDULED') {
      if (!rep.scheduledDate) return void alert('Choose the new date in “Reschedule to” first.');
      body.scheduledDate = rep.scheduledDate;
    }
    run(() => OpsApi.updateVisit(v.id, body), `Visit ${humanize(s)}`);
  };
  return (
    <>
      <Section title="Visit">
        <KV
          items={[
            ['Farmer', <button key="f" className="km-link" onClick={() => onOpen({ kind: 'farmer', id: v.farmerId })}>{v.farmer?.name} ({v.farmer?.farmerCode})</button>],
            ['Location', <Place key="p" r={v} />],
            ['Purpose', v.purpose],
            ['Scheduled', dateOnly(v.scheduledDate)],
            ['Actual visit', dateOnly(v.actualVisitDate)],
            ['Related case', v.advisoryCaseId ? <button key="a" className="km-link" onClick={() => onOpen({ kind: 'advisory', id: v.advisoryCaseId })}>Open advisory case</button> : null],
            ['Awaiting expert follow-up', v.awaitingExpertFollowUp ? 'Yes' : 'No'],
            ['Location note', 'Village-level only — no GPS coordinates are recorded for visits'],
          ]}
        />
      </Section>
      <Section title="Workflow">
        {can('field_visits.assign') && !['COMPLETED', 'CANCELLED'].includes(v.status) && (
          <Select aria-label="Assign expert" defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => OpsApi.assignVisit(v.id, { assignedExpertId: e.target.value }), 'Expert assigned')}>
            <option value="">{v.assignedExpertId ? 'Reassign expert…' : 'Assign expert…'}</option>
            {experts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.upcomingVisits ?? 0} upcoming)</option>)}
          </Select>
        )}
        {can('field_visits.edit') && (
          <>
            <Field label="Reschedule to"><Input type="date" min={new Date().toISOString().slice(0, 10)} value={rep.scheduledDate} onChange={(e) => setRep({ ...rep, scheduledDate: e.target.value })} /></Field>
            <StatusActions machine="visit" status={v.status} busy={busy} onChange={changeStatus} />
          </>
        )}
      </Section>
      {can('field_visits.edit') && !['CANCELLED'].includes(v.status) && (
        <Section title="Visit report">
          <div className="km-form">
            <Field label="Actual visit date"><Input type="date" max={new Date().toISOString().slice(0, 10)} value={rep.actualVisitDate} onChange={(e) => setRep({ ...rep, actualVisitDate: e.target.value })} /></Field>
            <Field label="Observations"><Textarea rows={3} value={rep.observations} onChange={(e) => setRep({ ...rep, observations: e.target.value })} /></Field>
            <Field label="Crop condition"><Input value={rep.cropCondition} onChange={(e) => setRep({ ...rep, cropCondition: e.target.value })} /></Field>
            <Field label="Farmer requirements"><Input value={rep.farmerRequirements} onChange={(e) => setRep({ ...rep, farmerRequirements: e.target.value })} /></Field>
            <Field label="Recommendations"><Textarea rows={2} value={rep.recommendations} onChange={(e) => setRep({ ...rep, recommendations: e.target.value })} /></Field>
            <Field label="Next action"><Input value={rep.nextAction} onChange={(e) => setRep({ ...rep, nextAction: e.target.value })} /></Field>
            <Button size="sm" variant="primary" loading={busy} onClick={() => run(() => OpsApi.updateVisit(v.id, { ...rep, scheduledDate: undefined, actualVisitDate: rep.actualVisitDate || undefined }), 'Report saved')}>
              Save report
            </Button>
          </div>
        </Section>
      )}
      <Section title="History"><ActivityList entityType="field_visit" entityId={v.id} preloaded={v.activity} refreshKey={Date.parse(v.updatedAt)} /></Section>
    </>
  );
};

const TicketBody: React.FC<{ id: string; onOpen: (o: Open) => void; onChanged: () => void; staff: Row[] }> = ({ id, onOpen, onChanged, staff }) => {
  const { can } = useAccess();
  const [t, setT] = useState<any>(null);
  const [noteText, setNoteText] = useState('');
  const [resolution, setResolution] = useState('');
  const [k, setK] = useState(0);
  const load = useCallback(() => {
    OpsApi.ticket(id).then((x) => (setT(x), setResolution(x.resolutionNotes ?? '')));
  }, [id]);
  useEffect(load, [load]);
  const refresh = () => (load(), setK((n) => n + 1), onChanged());
  const { busy, run } = useAct(refresh);
  if (!t) return <p className="km-muted">Loading ticket…</p>;
  return (
    <>
      <Section title="Ticket">
        <KV
          items={[
            ['Farmer', <button key="f" className="km-link" onClick={() => onOpen({ kind: 'farmer', id: t.farmerId })}>{t.farmer?.name} ({t.farmer?.farmerCode})</button>],
            ['Category', humanize(t.category)],
            ['Priority', <StatusBadge key="p" status={t.priority} />],
            ['Channel', humanize(t.channel)],
            ['Related record', t.relatedType ? `${humanize(t.relatedType)}` : null],
            ['Created', dateOnly(t.createdAt)],
          ]}
        />
        <p className="km-desc">{t.description}</p>
        {!t.contactActionsEnabled && (
          <div className="km-demo-inline"><PhoneOff size={14} aria-hidden /> Contact actions are disabled for synthetic demo records. Internal notes only.</div>
        )}
      </Section>
      <Section title="Workflow">
        {can('support.assign') && !['RESOLVED', 'CLOSED'].includes(t.status) && staff.length > 0 && (
          <Select aria-label="Assign to" defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => OpsApi.assignTicket(t.id, e.target.value), 'Ticket assigned')}>
            <option value="">{t.assignedStaffId ? 'Reassign…' : 'Assign to…'}</option>
            {staff.map((s) => <option key={s.staffId} value={s.staffId}>{s.staff?.name ?? s.staffId}</option>)}
          </Select>
        )}
        {can('support.edit') && (
          <>
            <Field label="Resolution notes"><Textarea rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} /></Field>
            <StatusActions machine="ticket" status={t.status} busy={busy} onChange={(s) => run(() => OpsApi.ticketStatus(t.id, { status: s, resolutionNotes: resolution || undefined }), `Ticket ${humanize(s)}`)} />
          </>
        )}
      </Section>
      <Section title="Communication history">
        {can('support.edit') && (
          <div className="ui-row" style={{ gap: 8, marginBottom: 10 }}>
            <Input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add internal note…" />
            <Button size="sm" disabled={!noteText.trim() || busy} onClick={() => run(() => OpsApi.ticketNote(t.id, noteText).then(() => setNoteText('')), 'Note added')}>Add</Button>
          </div>
        )}
        <ActivityList entityType="support_ticket" entityId={t.id} refreshKey={k} preloaded={t.activity} />
      </Section>
    </>
  );
};

const RowBody: React.FC<{ open: Open; onOpen: (o: Open) => void; onChanged: () => void; teams: Row[]; machines: Row[] }> = ({ open, onOpen, onChanged, teams, machines }) => {
  const { can } = useAccess();
  const { busy, run } = useAct(onChanged);
  const [review, setReview] = useState('');
  const r = open.row ?? ({} as Row);
  const farmerLink = r.farmerId ? (
    <button className="km-link" onClick={() => onOpen({ kind: 'farmer', id: r.farmerId })}>{r.farmer?.name ?? 'Open farmer'} {r.farmer?.farmerCode ? `(${r.farmer.farmerCode})` : ''}</button>
  ) : null;

  if (open.kind === 'soil')
    return (
      <>
        <div className="km-demo-inline">
          {r.labVerified ? 'Laboratory-verified result.' : r.testingSourceType === 'SYNTHETIC_DEMO' ? 'Synthetic values — not a laboratory result. Never use for prescriptions.' : 'Not laboratory-verified yet.'}
        </div>
        <Section title="Sample">
          <KV items={[['Farmer', farmerLink], ['Farm', r.farm?.code], ['Sample ID', r.sampleId], ['Sampled', dateOnly(r.sampledAt)], ['Tested', dateOnly(r.testedAt)], ['Source', r.testingSource], ['Soil type', humanize(r.soilType)], ['Review', <StatusBadge key="s" status={r.reviewStatus} />], ['Review notes', r.reviewNotes], ['Follow-up test due', dateOnly(r.followUpDueDate)]]} />
        </Section>
        <Section title="Parameters"><SoilParams t={r} /></Section>
        {can('agriculture.approve') && (
          <Section title="Expert review">
            <Textarea rows={2} value={review} onChange={(e) => setReview(e.target.value)} placeholder="Review notes" />
            <StatusActions machine="soil" status={r.reviewStatus} busy={busy} onChange={(s) => run(() => OpsApi.reviewSoil(r.id, { reviewStatus: s, reviewNotes: review || undefined }), `Soil test ${humanize(s)}`)} />
          </Section>
        )}
        <Section title="History"><ActivityList entityType="soil_test" entityId={r.id} /></Section>
      </>
    );

  if (open.kind === 'cycle')
    return (
      <>
        <Section title="Crop cycle">
          <KV items={[['Farmer', farmerLink], ['Farm', r.farm?.code], ['Crop', r.crop?.name], ['Season', `${humanize(r.season)} ${r.year}`], ['Area', `${r.areaAcres} acres`], ['Sowing', dateOnly(r.sowingDate)], ['Expected harvest', dateOnly(r.expectedHarvestDate)], ['Actual harvest', dateOnly(r.actualHarvestDate)], ['Irrigation', humanize(r.irrigationMethod)], ['Growth stage', humanize(r.growthStage)], ['Status', <StatusBadge key="s" status={r.status} />]]} />
        </Section>
        {(can('farmers.edit') || can('agriculture.edit')) && (
          <Section title="Update stage">
            <Select aria-label="Growth stage" defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => OpsApi.updateCycle(r.id, { growthStage: e.target.value }), 'Stage updated')}>
              <option value="">Change growth stage…</option>
              {['LAND_PREPARATION', 'SOWING', 'GERMINATION', 'VEGETATIVE', 'FLOWERING', 'FRUITING', 'MATURITY', 'HARVESTED', 'COMPLETED'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
          </Section>
        )}
        <Section title="History"><ActivityList entityType="crop_cycle" entityId={r.id} /></Section>
      </>
    );

  if (open.kind === 'labour')
    return (
      <>
        <Section title="Labour request">
          <KV items={[['Farmer', farmerLink], ['Location', <Place key="p" r={r} />], ['Work', humanize(r.taskType)], ['Crop', r.cropType], ['Workers needed', r.labourersRequired], ['Preferred start', dateOnly(r.preferredStartDate)], ['Duration', r.durationDays ? `${r.durationDays} day(s)` : null], ['Expected budget', r.totalBudget ? `${formatINR(r.totalBudget)}${r.dataEnvironment !== 'PRODUCTION' ? ' (illustrative)' : ''}` : null], ['Assigned team', r.assignedGroup ? `${r.assignedGroup.code} · ${r.assignedGroup.workersCount} workers` : 'Not assigned']]} />
          <p className="km-desc">{r.taskDescription}</p>
        </Section>
        <Section title="Workflow">
          {can('field_services.assign') && ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(r.status) && (
            <Select aria-label="Assign team" defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => OpsApi.assignTeam(r.id, e.target.value), 'Team assigned')}>
              <option value="">Assign labour team…</option>
              {teams.filter((t) => t.workersCount >= r.labourersRequired && !['UNAVAILABLE', 'TEMPORARILY_INACTIVE'].includes(t.availability)).map((t) => (
                <option key={t.id} value={t.id}>{t.code} · {t.workersCount} workers · {t.mandalName} · {humanize(t.availability)}</option>
              ))}
            </Select>
          )}
          {can('field_services.update_status') && <StatusActions machine="labour" status={r.status} busy={busy} onChange={(s) => run(() => OpsApi.labourStatus(r.id, s), `Request ${humanize(s)}`)} />}
        </Section>
        <Section title="History"><ActivityList entityType="labour_request" entityId={r.id} /></Section>
      </>
    );

  if (open.kind === 'booking')
    return (
      <>
        <Section title="Machinery booking">
          <KV items={[['Farmer', farmerLink], ['Location', <Place key="p" r={r} />], ['Service', r.serviceRequired], ['Machine needed', r.machineCategory], ['Requested date', dateOnly(r.requestedDate)], ['Duration', r.durationValue ? `${r.durationValue} ${humanize(r.durationUnit)}` : null], ['Farm area', r.farmAreaAcres ? `${r.farmAreaAcres} ac` : null], ['Assigned machine', r.machinery ? `${r.machinery.code} · ${r.machinery.name}` : 'Not assigned'], ['Expected cost', r.expectedCost ? `${formatINR(r.expectedCost)}${r.dataEnvironment !== 'PRODUCTION' ? ' (illustrative)' : ''}` : null], ['Cancel reason', r.cancelReason]]} />
        </Section>
        <Section title="Workflow">
          {can('field_services.assign') && ['REQUESTED', 'UNDER_REVIEW'].includes(r.status) && (
            <Select aria-label="Assign machine" defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => OpsApi.assignMachine(r.id, e.target.value), 'Machine assigned')}>
              <option value="">Assign {r.machineCategory}…</option>
              {machines.filter((m) => m.category === r.machineCategory && m.status === 'AVAILABLE' && m.listingStatus === 'PUBLISHED').map((m) => (
                <option key={m.id} value={m.id}>{m.code} · {m.mandalName} · {formatINR(m.rate)} {m.rateUnit}</option>
              ))}
            </Select>
          )}
          {can('field_services.update_status') && (
            <StatusActions
              machine="booking"
              status={r.status}
              busy={busy}
              onChange={(s) => {
                const reason = ['CANCELLED', 'REJECTED'].includes(s) ? window.prompt('Reason?') : undefined;
                if (['CANCELLED', 'REJECTED'].includes(s) && !reason) return;
                run(() => OpsApi.bookingStatus(r.id, { status: s, cancelReason: reason ?? undefined }), `Booking ${humanize(s)}`);
              }}
            />
          )}
        </Section>
        <Section title="History"><ActivityList entityType="machinery_booking" entityId={r.id} /></Section>
      </>
    );

  if (open.kind === 'recommendation')
    return (
      <>
        <Section title="Recommendation">
          <KV items={[['Farmer', farmerLink], ['Type', humanize(r.recommendationType)], ['Growth stage', humanize(r.growthStage)], ['Issue', r.issue], ['Linked product', r.product ? `${r.product.name} (reference only)` : null], ['Dose', r.doseText ?? 'Not stated'], ['Reference', r.referenceSource], ['Approval', <StatusBadge key="a" status={r.approvalStatus} />], ['Rejection reason', r.rejectionReason]]} />
          <p className="km-desc">{r.recommendationText}</p>
        </Section>
        {(can('agriculture.create') || can('agriculture.approve')) && (
          <Section title="Approval">
            <StatusActions
              machine="recommendation"
              status={r.approvalStatus}
              busy={busy}
              onChange={(s) => {
                const reason = s === 'REJECTED' ? window.prompt('Reason for rejection?') : undefined;
                if (s === 'REJECTED' && !reason) return;
                run(() => OpsApi.recommendationApproval(r.id, { approvalStatus: s, rejectionReason: reason ?? undefined }), `Recommendation ${humanize(s)}`);
              }}
            />
          </Section>
        )}
        <Section title="History"><ActivityList entityType="recommendation" entityId={r.id} /></Section>
      </>
    );

  if (open.kind === 'procurement')
    return (
      <>
        <Section title="Farmer / seller procurement request">
          <KV items={[['Seller', r.seller ? <button key="s" className="km-link" onClick={() => onOpen({ kind: 'farmer', id: r.sellerId })}>{r.seller.name} ({r.seller.farmerCode})</button> : null], ['Commodity', r.productName], ['Quantity', `${r.maxQuantity ?? r.minQuantity ?? '—'} ${r.quantityUnit ?? ''}`], ['Quality grade', r.qualityGrade], ['Expected price', r.price ? `${formatINR(r.price)} ${r.priceUnit ?? ''}${r.dataEnvironment !== 'PRODUCTION' ? ' (illustrative)' : ''}` : null], ['Available from', dateOnly(r.harvestAvailableFrom)], ['Village', r.village], ['Stage', <StatusBadge key="st" status={r.procurementStage} />]]} />
        </Section>
        {can('procurement.edit') && (
          <Section title="Procurement workflow">
            <StatusActions machine="procurement" status={r.procurementStage ?? 'SUBMITTED'} busy={busy} onChange={(s) => run(() => OpsApi.procurementStage(r.id, s), `Moved to ${humanize(s)}`)} />
          </Section>
        )}
        <Section title="History"><ActivityList entityType="procurement_listing" entityId={r.id} /></Section>
      </>
    );
  return null;
};

export const RecordDrawer: React.FC<{
  open: Open | null;
  onClose: () => void;
  onOpen: (o: Open) => void;
  onChanged: () => void;
  experts: Row[];
  staff: Row[];
  teams: Row[];
  machines: Row[];
}> = ({ open, onClose, onOpen, onChanged, experts, staff, teams, machines }) => {
  const { isDemo } = useDataEnvironment();
  if (!open) return null;
  const titles: Record<Kind, string> = {
    farmer: 'Farmer 360', advisory: 'Advisory case', visit: 'Field visit', ticket: 'Support ticket', soil: 'Soil test', cycle: 'Crop cycle',
    labour: 'Labour request', booking: 'Machinery booking', recommendation: 'Recommendation', procurement: 'Procurement request',
  };
  const code = open.row?.code ?? open.row?.requestCode ?? open.row?.listingCode ?? open.row?.farmerCode ?? '';
  return (
    <SideDrawer
      open
      onClose={onClose}
      width={620}
      title={<span className="ui-row" style={{ gap: 8 }}>{titles[open.kind]} {isDemo && <DemoTag env="DEMO" />}</span>}
      subtitle={code ? <code>{code}</code> : undefined}
    >
      <div key={`${open.kind}:${open.id}`}>
        {open.kind === 'farmer' && <FarmerBody id={open.id} onOpen={onOpen} onChanged={onChanged} />}
        {open.kind === 'advisory' && <AdvisoryBody id={open.id} onOpen={onOpen} onChanged={onChanged} experts={experts} />}
        {open.kind === 'visit' && <VisitBody id={open.id} onOpen={onOpen} onChanged={onChanged} experts={experts} />}
        {open.kind === 'ticket' && <TicketBody id={open.id} onOpen={onOpen} onChanged={onChanged} staff={staff} />}
        {['soil', 'cycle', 'labour', 'booking', 'recommendation', 'procurement'].includes(open.kind) && (
          <RowBody open={open} onOpen={onOpen} onChanged={() => (onChanged(), onClose())} teams={teams} machines={machines} />
        )}
      </div>
    </SideDrawer>
  );
};

