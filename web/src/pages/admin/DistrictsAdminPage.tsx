import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, ExternalLink, Landmark, MapPinned, Plus, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { DistrictsApi, GeoApi, GeoVillage, Row } from '../../api/districtOps.api.js';
import { useAccess } from '../../context/AccessContext.js';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  errorMessage,
  Field,
  formatNumber,
  humanize,
  Input,
  Modal,
  PageHeader,
  Select,
  SkeletonRows,
  StatusBadge,
  Table,
  Textarea,
  useConfirm,
  useToast,
} from '../../components/ui/index.js';
import { DemoBanner } from '../../components/districtOps/shared.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';

const STATUS_FLOW: Record<string, string[]> = {
  PLANNED: ['ONBOARDING', 'INACTIVE'],
  ONBOARDING: ['ACTIVE_PILOT', 'PLANNED', 'INACTIVE'],
  ACTIVE_PILOT: ['ACTIVE', 'PAUSED', 'INACTIVE'],
  ACTIVE: ['PAUSED', 'INACTIVE'],
  PAUSED: ['ACTIVE_PILOT', 'ACTIVE', 'INACTIVE'],
  INACTIVE: ['PLANNED', 'ONBOARDING'],
};

const SERVICE_LABEL: Record<string, string> = {
  FARMER_MANAGEMENT: 'Farmer Management', LABOUR_MANAGEMENT: 'Labour Management', MACHINERY_MANAGEMENT: 'Machinery Management', SOIL_MANAGEMENT: 'Soil Management',
  CROP_MANAGEMENT: 'Crop Management', FERTILIZER_GUIDANCE: 'Fertilizer Guidance', AGRICULTURE_ADVISORY: 'Agriculture Advisory', FIELD_VISITS: 'Field Visits',
  EXPERT_CONSULTATIONS: 'Expert Consultations', AGRI_BAZAAR: 'Agri Bazaar', PROCUREMENT: 'Procurement', KM360_AI: 'KM 360 AI',
};

const statusTone = (s: string) => (s === 'ACTIVE' ? 'success' : s === 'ACTIVE_PILOT' ? 'info' : s === 'INACTIVE' ? 'danger' : s === 'PAUSED' ? 'warning' : 'neutral');

export const DistrictsAdminPage: React.FC = () => {
  const { can } = useAccess();
  const { env } = useDataEnvironment();
  const manage = can('districts.manage');
  const toast = useToast();
  const confirm = useConfirm();
  const [list, setList] = useState<Row[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [staff, setStaff] = useState<{ assignments: Row[]; candidates: Row[] } | null>(null);
  const [mandalOpen, setMandalOpen] = useState<string | null>(null);
  const [villages, setVillages] = useState<GeoVillage[]>([]);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(() => {
    DistrictsApi.list()
      .then((r) => {
        setList(r.data);
        setSelected((s) => s ?? r.data[0]?.id ?? null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);
  const loadDetail = useCallback(() => {
    if (!selected) return;
    setDetail(null);
    DistrictsApi.get(selected).then(setDetail).catch((e) => setError(errorMessage(e)));
    DistrictsApi.staff(selected).then(setStaff).catch(() => setStaff(null));
  }, [selected]);
  useEffect(loadList, [loadList, env]);
  useEffect(loadDetail, [loadDetail, env]);
  useEffect(() => {
    setVillages([]);
    if (mandalOpen) GeoApi.villages({ mandalId: mandalOpen }).then(setVillages).catch(() => undefined);
  }, [mandalOpen]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      loadList();
      loadDetail();
    } catch (e) {
      toast.error('Not saved', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !list) return <Card padded><EmptyState title="Could not load districts" text={error} action={<Button onClick={loadList}>Retry</Button>} /></Card>;

  return (
    <div className="ui-page">
      <PageHeader
        title="Districts & Rollout"
        icon={Landmark}
        crumbs={['Administration', 'Districts']}
        subtitle="One platform, district by district. Published administrative figures are official reference data — not Kissan Mithar coverage."
        actions={
          <>
            <Button icon={RefreshCw} onClick={() => (loadList(), loadDetail())}>Refresh</Button>
            {manage && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>Add district</Button>}
          </>
        }
      />
      <DemoBanner />
      <div className="km-district-grid">
        {!list ? (
          <SkeletonRows rows={3} />
        ) : (
          list.map((d) => (
            <Card key={d.id} interactive padded onClick={() => setSelected(d.id)} className={selected === d.id ? 'km-district-card is-selected' : 'km-district-card'}>
              <div className="ui-row" style={{ justifyContent: 'space-between' }}>
                <strong>{d.name}</strong>
                <Badge tone={statusTone(d.operationalStatus) as any}>{humanize(d.operationalStatus)}</Badge>
              </div>
              <div className="km-muted">{d.stateName} · HQ {d.headquarters ?? '—'}</div>
              <div className="km-district-card__stats">
                <span><strong>{formatNumber(d.stats.counts.farmers)}</strong> farmers</span>
                <span><strong>{formatNumber(d.stats.counts.farms)}</strong> farms</span>
                <span><strong>{d.stats.geography.mandals}</strong> mandals</span>
                <span><strong>{d.stats.geography.villages}</strong> villages</span>
              </div>
              <div className="km-muted">{env === 'DEMO' ? 'Operational counts: demo data' : 'Operational counts: production data'}</div>
            </Card>
          ))
        )}
      </div>

      {detail && (
        <>
          <div className="km-two-col">
            <Card padded>
              <CardHeader title={`${detail.name} — district profile`} icon={MapPinned} subtitle={<a href={detail.sourceReference} target="_blank" rel="noreferrer">Official source <ExternalLink size={12} /></a>} />
              <dl className="km-kv">
                <dt>Country / State</dt><dd>India / {detail.stateName}</dd>
                <dt>Headquarters</dt><dd>{detail.headquarters}</dd>
                <dt>Area</dt><dd>{detail.areaSqKm ? `${formatNumber(detail.areaSqKm)} sq. km` : '—'}</dd>
                <dt>Revenue divisions</dt><dd>{detail.publishedRevenueDivisions} (published) · {detail.revenueDivisions.map((r: Row) => r.name).join(', ')}</dd>
                <dt>Revenue mandals</dt><dd>{detail.publishedRevenueMandals} (published) · {detail.mandals.length} in master data</dd>
                <dt>Gram Panchayats</dt><dd>{detail.publishedGramPanchayats} (published GP count — not a village count)</dd>
                <dt>Villages in master data</dt><dd>{detail.stats.geography.villages} official revenue villages</dd>
                <dt>Verified</dt><dd>{detail.verifiedAt ? new Date(detail.verifiedAt).toLocaleDateString('en-IN') : '—'}</dd>
                <dt>Status</dt><dd><Badge tone={statusTone(detail.operationalStatus) as any}>{humanize(detail.operationalStatus)}</Badge>{detail.launchedAt ? ` since ${new Date(detail.launchedAt).toLocaleDateString('en-IN')}` : ''}</dd>
              </dl>
              {manage && (
                <div className="ui-row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                  {(STATUS_FLOW[detail.operationalStatus] ?? []).map((s) => (
                    <Button
                      key={s}
                      size="sm"
                      variant={s === 'INACTIVE' ? 'ghost' : 'secondary'}
                      disabled={busy}
                      onClick={async () => {
                        if (await confirm({ title: `Move ${detail.name} to ${humanize(s)}?`, description: 'This changes which districts are shown as operational.', confirmLabel: 'Change status' } as any))
                          act(() => DistrictsApi.setStatus(detail.id, s), `District is now ${humanize(s)}`);
                      }}
                    >
                      → {humanize(s)}
                    </Button>
                  ))}
                </div>
              )}
            </Card>
            <Card padded>
              <CardHeader title="Rollout progress" subtitle="Each step is derived from data. Demo records never complete a step." />
              <ul className="km-checklist">
                {detail.stats.rollout.map((s: Row) => (
                  <li key={s.key} className={s.done ? 'is-done' : ''}>
                    {s.done ? <CheckCircle2 size={16} color="#15803d" aria-hidden /> : <Circle size={16} aria-hidden />}
                    <div>
                      <div>{s.label}</div>
                      {s.detail && <div className="km-muted">{s.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <Card padded style={{ marginTop: 16 }}>
            <CardHeader title="Service switches" subtitle="“Enabled” only means the module is configured. Commercial launch and verified providers are tracked separately." />
            <div className="km-service-grid">
              {detail.services.map((s: Row) => (
                <div key={s.serviceKey} className="km-service">
                  <div className="km-service__name">{SERVICE_LABEL[s.serviceKey] ?? humanize(s.serviceKey)}</div>
                  {manage ? (
                    <div className="ui-row" style={{ gap: 6 }}>
                      <Select aria-label="Platform status" value={s.status} disabled={busy} onChange={(e) => act(() => DistrictsApi.setService(detail.id, s.serviceKey, { status: e.target.value, commercialStatus: e.target.value === 'DISABLED' ? 'NOT_LAUNCHED' : s.commercialStatus }), 'Service updated')}>
                        {['ENABLED', 'PILOT', 'DISABLED'].map((o) => <option key={o} value={o}>{humanize(o)}</option>)}
                      </Select>
                      <Select aria-label="Commercial status" value={s.commercialStatus} disabled={busy || s.status === 'DISABLED'} onChange={(e) => act(() => DistrictsApi.setService(detail.id, s.serviceKey, { status: s.status, commercialStatus: e.target.value }), 'Service updated')}>
                        {['NOT_LAUNCHED', 'PILOT', 'OPERATIONAL'].map((o) => <option key={o} value={o}>{humanize(o)}</option>)}
                      </Select>
                    </div>
                  ) : (
                    <div className="ui-row" style={{ gap: 6 }}>
                      <StatusBadge status={s.status} />
                      <Badge tone="neutral">{humanize(s.commercialStatus)}</Badge>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <div className="km-two-col" style={{ marginTop: 16 }}>
            <Card padded>
              <CardHeader title={`Mandals (${detail.mandals.length})`} subtitle="Official master data with published spellings stored as aliases" />
              <Table
                columns={[
                  { key: 'name', header: 'Mandal', render: (m: Row) => <div><strong>{m.name}</strong>{m.aliases.length ? <div className="km-muted">also: {m.aliases.join(', ')}</div> : null}</div>, sortValue: (m) => m.name },
                  { key: 'villages', header: 'Villages', render: (m: Row) => (m.villageCount ? m.villageCount : <Badge tone="warning" title="The district portal publishes no village table for this mandal">Not published</Badge>), align: 'right', sortValue: (m) => m.villageCount },
                  { key: 'code', header: 'Code', render: (m: Row) => <code>{m.code}</code> },
                ]}
                rows={detail.mandals}
                rowKey={(m) => m.id}
                onRowClick={(m) => setMandalOpen(m.id === mandalOpen ? null : m.id)}
                pageSize={13}
              />
            </Card>
            <Card padded>
              <CardHeader title={mandalOpen ? `Villages — ${detail.mandals.find((m: Row) => m.id === mandalOpen)?.name}` : 'Villages'} subtitle="Select a mandal to list its official villages and codes" />
              {mandalOpen ? (
                villages.length ? (
                  <Table
                    columns={[
                      { key: 'name', header: 'Village', render: (v: Row) => v.name, sortValue: (v) => v.name },
                      { key: 'code', header: 'Official code', render: (v: Row) => <code>{v.officialCode}</code>, sortValue: (v) => v.officialCode },
                    ]}
                    rows={villages as any}
                    rowKey={(v) => v.id}
                    pageSize={12}
                  />
                ) : (
                  <EmptyState title="No villages published" text="The official district listing has no village table for this mandal. Villages are not invented — import them once the district publishes them." />
                )
              ) : (
                <EmptyState title="Choose a mandal" />
              )}
            </Card>
          </div>

          <Card padded style={{ marginTop: 16 }}>
            <CardHeader title="District staff" subtitle="Staff only see records of districts they are assigned to. The Founder / Super Admin is company-wide. Changes apply within ~30 seconds." />
            {staff ? (
              <>
                <Table
                  columns={[
                    { key: 'name', header: 'Staff member', render: (a: Row) => a.staff?.name ?? a.staffId, sortValue: (a) => a.staff?.name },
                    { key: 'role', header: 'Business role', render: (a: Row) => humanize(a.staff?.staffRole) },
                    { key: 'as', header: 'District role', render: (a: Row) => <Badge tone={a.assignmentRole === 'DISTRICT_MANAGER' ? 'info' : 'neutral'}>{humanize(a.assignmentRole)}</Badge> },
                    {
                      key: 'x', header: '', align: 'right',
                      render: (a: Row) => manage ? (
                        <Button size="sm" variant="ghost" icon={Trash2} iconOnly disabled={busy} onClick={(e) => { e.stopPropagation(); act(() => DistrictsApi.removeStaff(detail.id, a.id), 'Assignment removed'); }}>Remove</Button>
                      ) : null,
                    },
                  ]}
                  rows={staff.assignments}
                  rowKey={(a) => a.id}
                  empty={{ title: 'No staff assigned', text: 'Assign at least one staff member before activating the district.' }}
                />
                {manage && staff.candidates.length > 0 && <AssignStaff candidates={staff.candidates} busy={busy} onAssign={(id, role) => act(() => DistrictsApi.assignStaff(detail.id, id, role), 'Staff assigned')} />}
              </>
            ) : (
              <SkeletonRows rows={3} />
            )}
          </Card>
        </>
      )}
      {creating && <CreateDistrict onClose={() => setCreating(false)} onCreated={(id) => (setCreating(false), loadList(), setSelected(id))} />}
    </div>
  );
};

const AssignStaff: React.FC<{ candidates: Row[]; busy: boolean; onAssign: (id: string, role: string) => void }> = ({ candidates, busy, onAssign }) => {
  const [id, setId] = useState('');
  const [role, setRole] = useState('STAFF');
  return (
    <div className="ui-row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
      <Select aria-label="Staff member" value={id} onChange={(e) => setId(e.target.value)}>
        <option value="">Choose staff member…</option>
        {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} — {humanize(c.staffRole)}</option>)}
      </Select>
      <Select aria-label="District role" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="STAFF">Staff</option>
        <option value="DISTRICT_MANAGER">District manager</option>
      </Select>
      <Button icon={UserPlus} disabled={!id || busy} onClick={() => (onAssign(id, role), setId(''))}>Assign</Button>
    </div>
  );
};

const CreateDistrict: React.FC<{ onClose: () => void; onCreated: (id: string) => void }> = ({ onClose, onCreated }) => {
  const toast = useToast();
  const [v, setV] = useState<Record<string, string>>({ stateId: 'TG', code: 'TG-' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const num = (k: string) => (v[k] ? Number(v[k]) : null);
  const submit = async () => {
    setBusy(true);
    try {
      const d = await DistrictsApi.create({
        code: v.code.trim().toUpperCase(), name: v.name, stateId: v.stateId, headquarters: v.headquarters || null, areaSqKm: num('areaSqKm'),
        publishedRevenueDivisions: num('divisions'), publishedRevenueMandals: num('mandals'), publishedGramPanchayats: num('gps'), sourceReference: v.sourceReference, notes: v.notes || null,
      });
      toast.success('District created', 'It starts as PLANNED with every service disabled.');
      onCreated(d.id);
    } catch (e) {
      toast.error('Could not create district', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Add district"
      description="Enter only official, published figures and link the source. Mandals and villages are imported from the official listing afterwards."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Create</Button></>}
    >
      <div className="km-form">
        <Field label="District code" required hint="e.g. TG-WNP"><Input value={v.code} onChange={set('code')} /></Field>
        <Field label="District name" required><Input value={v.name ?? ''} onChange={set('name')} /></Field>
        <Field label="State" required hint="State master id (TG = Telangana)"><Input value={v.stateId} onChange={set('stateId')} /></Field>
        <Field label="Headquarters"><Input value={v.headquarters ?? ''} onChange={set('headquarters')} /></Field>
        <div className="ui-row" style={{ gap: 8 }}>
          <Field label="Area (sq. km)"><Input type="number" value={v.areaSqKm ?? ''} onChange={set('areaSqKm')} /></Field>
          <Field label="Revenue divisions"><Input type="number" value={v.divisions ?? ''} onChange={set('divisions')} /></Field>
        </div>
        <div className="ui-row" style={{ gap: 8 }}>
          <Field label="Revenue mandals"><Input type="number" value={v.mandals ?? ''} onChange={set('mandals')} /></Field>
          <Field label="Gram Panchayats"><Input type="number" value={v.gps ?? ''} onChange={set('gps')} /></Field>
        </div>
        <Field label="Official source URL" required><Input value={v.sourceReference ?? ''} onChange={set('sourceReference')} placeholder="https://<district>.telangana.gov.in/demography/" /></Field>
        <Field label="Notes"><Textarea rows={2} value={v.notes ?? ''} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
};

export default DistrictsAdminPage;
