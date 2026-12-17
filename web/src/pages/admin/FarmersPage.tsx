import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bug,
  Download,
  HardHat,
  Leaf,
  MapPin,
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  ShoppingCart,
  Smartphone,
  Sprout,
  TreeDeciduous,
  UserPlus,
  Users,
} from 'lucide-react';
import { FarmerApi, FarmerDossier, FarmerListItem, ListFarmersParams } from '../../api/farmer.api.js';
import { AnalyticsApi, ExecutiveSummary, InsightsApi } from '../../api/analytics.api.js';
import { apiClient } from '../../api/client.js';
import { useAccess } from '../../context/AccessContext.js';
import { FarmRecordBook } from '../../components/farmers/FarmRecordBook.js';
import { FarmRecordsOverview } from '../../components/farmers/FarmRecordsOverview.js';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  KpiCard,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  SideDrawer,
  Skeleton,
  StatusBadge,
  Table,
  Tabs,
  Timeline,
  errorMessage,
  formatDate,
  formatNumber,
  humanize,
  timeAgo,
  useIntent,
  useToast,
} from '../../components/ui/index.js';

const LANGUAGES: Record<string, string> = { en: 'English', te: 'Telugu', hi: 'Hindi', kn: 'Kannada' };
const CROPS = ['Paddy', 'Cotton', 'Maize', 'Chilli', 'Tomato', 'Mango', 'Groundnut', 'Turmeric', 'Sugarcane', 'Red Gram', 'Other'];
const STATES = ['Telangana', 'Andhra Pradesh', 'Karnataka', 'Maharashtra', 'Tamil Nadu'];
const PAGE_SIZE = 12;

interface FarmerForm {
  name: string;
  phoneNumber: string;
  village: string;
  district: string;
  state: string;
  landAcres: string;
  primaryCrop: string;
  languageCode: string;
}
const EMPTY_FORM: FarmerForm = { name: '', phoneNumber: '', village: '', district: '', state: 'Telangana', landAcres: '', primaryCrop: 'Paddy', languageCode: 'te' };

const serviceCount = (f: FarmerListItem) => Object.values(f._count || {}).reduce((a, n) => a + (n || 0), 0);

export const FarmersPage: React.FC = () => {
  const { can } = useAccess();
  const toast = useToast();

  const [rows, setRows] = useState<FarmerListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [district, setDistrict] = useState('');
  const [crop, setCrop] = useState('');
  const [sort, setSort] = useState<'newest' | 'name' | 'land'>('newest');
  const [districts, setDistricts] = useState<string[]>([]);
  const [cropOptions, setCropOptions] = useState<string[]>([]);
  const [summary, setSummary] = useState<ExecutiveSummary | null>(null);
  const [newIn30, setNewIn30] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  // dossier
  const [openId, setOpenId] = useState<string | null>(null);
  const [dossier, setDossier] = useState<FarmerDossier | null>(null);
  const [dossierTab, setDossierTab] = useState<'overview' | 'history' | 'records'>('overview');
  // Directory, or the farm record books farmers keep in the app
  const [pageTab, setPageTab] = useState<'directory' | 'records'>('directory');

  // create / edit
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [form, setForm] = useState<FarmerForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof FarmerForm, string>>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [debounced, district, crop, sort]);

  const params: ListFarmersParams = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debounced || undefined,
      district: district || undefined,
      primaryCrop: crop || undefined,
      sortBy: sort === 'name' ? 'name' : sort === 'land' ? 'landAcres' : 'createdAt',
      sortOrder: sort === 'name' ? 'asc' : 'desc',
    }),
    [page, debounced, district, crop, sort]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await FarmerApi.listFarmers(params);
      setRows(res.data || []);
      setTotal(res.pagination?.total ?? res.count ?? 0);
    } catch (err) {
      toast.error('Could not load farmers', errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [params, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // Filter options + KPIs (independent of the current page)
  const loadMeta = useCallback(() => {
    apiClient
      .get('/farmers/facets')
      .then((r) => {
        setDistricts(r.data?.data?.districts ?? []);
        setCropOptions(r.data?.data?.crops ?? []);
      })
      .catch(() => {});
    AnalyticsApi.getExecutiveSummary('30d').then(setSummary).catch(() => {});
    InsightsApi.getTrends(6)
      .then((t) => setNewIn30(t.deltas.farmers.current))
      .catch(() => {});
  }, []);
  useEffect(loadMeta, [loadMeta]);

  const openDossier = useCallback(
    async (id: string) => {
      setOpenId(id);
      setDossier(null);
      setDossierTab('overview');
      try {
        setDossier(await FarmerApi.getDossier(id));
      } catch (err) {
        toast.error('Could not load farmer dossier', errorMessage(err));
        setOpenId(null);
      }
    },
    [toast]
  );

  const openCreate = useCallback(() => {
    setForm(EMPTY_FORM);
    setErrors({});
    setFormMode('create');
  }, []);

  useIntent('farmers:add', () => can('farmers.create') && openCreate());
  useIntent('farmers:open', (i) => void openDossier(i.id));

  const openEdit = () => {
    if (!dossier) return;
    setForm({
      name: dossier.name,
      phoneNumber: dossier.phoneNumber,
      village: dossier.village || '',
      district: dossier.district || '',
      state: dossier.state || 'Telangana',
      landAcres: dossier.landAcres ? String(dossier.landAcres) : '',
      primaryCrop: dossier.primaryCrop || 'Other',
      languageCode: dossier.languageCode || 'en',
    });
    setErrors({});
    setFormMode('edit');
  };

  const validate = () => {
    const e: Partial<Record<keyof FarmerForm, string>> = {};
    if (form.name.trim().length < 2) e.name = 'Enter the farmer’s full name';
    if (formMode === 'create' && !/^(\+?91)?[6-9]\d{9}$/.test(form.phoneNumber.replace(/[\s-]/g, ''))) e.phoneNumber = 'Enter a valid 10-digit Indian mobile number';
    if (form.landAcres && (Number.isNaN(Number(form.landAcres)) || Number(form.landAcres) < 0)) e.landAcres = 'Enter acres as a number';
    if (form.district.trim().length < 2) e.district = 'District is required';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setSaving(true);
    const body = {
      name: form.name.trim(),
      village: form.village.trim() || undefined,
      district: form.district.trim() || undefined,
      state: form.state || undefined,
      landAcres: form.landAcres ? Number(form.landAcres) : undefined,
      primaryCrop: form.primaryCrop || undefined,
      languageCode: form.languageCode,
    };
    try {
      if (formMode === 'create') {
        const res = await apiClient.post('/farmers', { ...body, phoneNumber: form.phoneNumber });
        const created = res.data?.data;
        toast.success('Farmer registered', `${created?.name} can now sign in to the app with ${created?.phoneNumber}`);
        setFormMode(null);
        void load();
        loadMeta();
        if (created?.id) void openDossier(created.id);
      } else if (dossier) {
        await FarmerApi.updateFarmer(dossier.id, body as any);
        toast.success('Profile updated', form.name);
        setFormMode(null);
        void openDossier(dossier.id);
        void load();
      }
    } catch (err) {
      toast.error(formMode === 'create' ? 'Registration failed' : 'Update failed', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      // The API pages at 100 rows; walk every page of the current filter set
      const all: FarmerListItem[] = [];
      for (let p = 1; p <= 200; p++) {
        const res = await FarmerApi.listFarmers({ ...params, page: p, limit: 100 });
        all.push(...(res.data || []));
        if (p >= (res.pagination?.totalPages ?? 1)) break;
      }
      const res = { data: all };
      const header = ['Farmer ID', 'Name', 'Phone', 'Village', 'District', 'State', 'Land (acres)', 'Primary crop', 'Language', 'Services used', 'Registered'];
      const lines = (res.data || []).map((f) =>
        [f.id, f.name, f.phoneNumber, f.village, f.district, f.state, f.landAcres, f.primaryCrop, LANGUAGES[f.languageCode] || f.languageCode, serviceCount(f), formatDate(f.createdAt)]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(',')
      );
      const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kissan-mithar-farmers-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Export ready', `${lines.length} farmers exported`);
    } catch (err) {
      toast.error('Export failed', errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const history = useMemo(() => {
    if (!dossier) return [];
    const items: Array<{ id: string; icon: typeof Leaf; color: string; soft: string; title: string; meta: string; status: string; at: string }> = [];
    dossier.orchardRequests?.forEach((r) => items.push({ id: `o-${r.id}`, icon: TreeDeciduous, color: '#15803d', soft: '#e3f6e8', title: 'Orchard survey', meta: r.expert?.name ? `Expert: ${r.expert.name}` : 'Awaiting expert', status: r.status, at: r.submittedAt }));
    dossier.fertilizerRequests?.forEach((r) => items.push({ id: `f-${r.id}`, icon: Leaf, color: '#0d9488', soft: '#e0f5f2', title: `Fertilizer guidance · ${r.cropType || 'crop'}`, meta: [r.soilType, r.landAcres ? `${r.landAcres} ac` : null].filter(Boolean).join(' · '), status: r.status, at: r.submittedAt }));
    dossier.diseaseRequests?.forEach((r) => items.push({ id: `d-${r.id}`, icon: Bug, color: '#be123c', soft: '#fde8ec', title: `Disease help · ${r.cropType || 'crop'}`, meta: r.treatment?.diseaseName || r.affectedPart || '', status: r.status, at: r.submittedAt }));
    dossier.labourRequests?.forEach((r) => items.push({ id: `l-${r.id}`, icon: HardHat, color: '#b45309', soft: '#fff3d6', title: `Labour · ${humanize(r.taskType)}`, meta: `${r.labourersRequired} workers`, status: r.status, at: r.submittedAt }));
    dossier.consultations?.forEach((r) => items.push({ id: `c-${r.id}`, icon: PhoneCall, color: '#7c3aed', soft: '#efe8fd', title: `${humanize(r.mode)} consultation · ${r.category}`, meta: r.expert?.name || '', status: r.status, at: r.scheduledAt }));
    dossier.agriProductListings?.forEach((r) => items.push({ id: `bl-${r.id}`, icon: ShoppingCart, color: '#2563eb', soft: '#e6effd', title: `Bazaar listing · ${r.productName || 'produce'}`, meta: r.variety || '', status: r.status, at: r.createdAt }));
    dossier.agriProductRequests?.forEach((r) => items.push({ id: `br-${r.id}`, icon: ShoppingCart, color: '#c2410c', soft: '#fdeee4', title: `Buyer request · ${r.productName}`, meta: `${r.requiredQuantity} ${r.quantityUnit}`, status: r.status, at: r.createdAt }));
    return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [dossier]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const set = (k: keyof FarmerForm, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const canCall = (phone?: string) => phone && !phone.includes('•');

  return (
    <div className="ui-page">
      <PageHeader
        icon={Users}
        crumbs={['Farmers & Advisory', 'Farmers']}
        title="Farmer Directory"
        subtitle="Every registered farmer, their land, crops and complete service history."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => { void load(); loadMeta(); }}>
              Refresh
            </Button>
            {can('farmers.export') && (
              <Button variant="secondary" icon={Download} onClick={() => void exportCsv()} loading={exporting}>
                Export CSV
              </Button>
            )}
            {can('farmers.create') && (
              <Button variant="primary" icon={UserPlus} onClick={openCreate}>
                Register farmer
              </Button>
            )}
          </>
        }
      />

      <Tabs
        ariaLabel="Farmer views"
        value={pageTab}
        onChange={setPageTab}
        items={[
          { key: 'directory', label: 'Directory' },
          { key: 'records', label: 'Farm Records' },
        ]}
      />

      {pageTab === 'records' ? (
        <FarmRecordsOverview onOpenFarmer={(id) => void openDossier(id)} />
      ) : (
        <>
        <div className="ui-grid ui-grid--kpi">
          <KpiCard label="Registered farmers" value={formatNumber(summary?.farmers.total)} icon={Users} loading={!summary} />
          <KpiCard label="Joined in 30 days" value={newIn30 ?? '—'} icon={UserPlus} color="#2563eb" soft="#e6effd" loading={newIn30 === null} />
          <KpiCard label="App devices registered" value={formatNumber(summary?.farmers.totalDevices)} icon={Smartphone} color="#7c3aed" soft="#efe8fd" loading={!summary} />
          <KpiCard label="Active on app (30d)" value={formatNumber(summary?.farmers.activeDevices30d)} icon={Sprout} color="#b45309" soft="#fff3d6" loading={!summary} />
        </div>

        <Card>
          <div className="ui-toolbar" style={{ padding: '1rem 1.25rem' }}>
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, phone or village" />
            <Select value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="District" style={{ width: 180 }}>
              <option value="">All districts</option>
              {districts.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
            <Select value={crop} onChange={(e) => setCrop(e.target.value)} aria-label="Primary crop" style={{ width: 160 }}>
              <option value="">All crops</option>
              {(cropOptions.length ? cropOptions : CROPS.filter((c) => c !== 'Other')).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort" style={{ width: 170, marginLeft: 'auto' }}>
              <option value="newest">Newest first</option>
              <option value="name">Name A–Z</option>
              <option value="land">Largest land holding</option>
            </Select>
          </div>
          <Table
            rows={rows}
            rowKey={(f) => f.id}
            loading={loading && rows.length === 0}
            onRowClick={(f) => void openDossier(f.id)}
            pageSize={PAGE_SIZE}
            empty={{
              title: debounced || district || crop ? 'No farmers match these filters' : 'No farmers registered yet',
              text: debounced || district || crop ? 'Try a different search or clear the filters.' : 'Register the first farmer to get started.',
              icon: Users,
              action: can('farmers.create') && !debounced ? <Button variant="primary" icon={Plus} onClick={openCreate}>Register farmer</Button> : undefined,
            }}
            columns={[
              {
                key: 'name',
                header: 'Farmer',
                render: (f) => (
                  <div className="ui-row">
                    <Avatar name={f.name} size={34} />
                    <div style={{ minWidth: 0 }}>
                      <div className="ui-cell-primary">{f.name}</div>
                      <div className="ui-cell-sub">{f.phoneNumber}</div>
                    </div>
                  </div>
                ),
              },
              { key: 'loc', header: 'Location', render: (f) => (<div><div>{f.village || '—'}</div><div className="ui-cell-sub">{[f.district, f.state].filter(Boolean).join(', ')}</div></div>) },
              { key: 'crop', header: 'Crop', render: (f) => (f.primaryCrop ? <Badge tone="success">{f.primaryCrop}</Badge> : '—') },
              { key: 'land', header: 'Land', align: 'right', render: (f) => (f.landAcres ? `${f.landAcres} ac` : '—') },
              { key: 'services', header: 'Services', align: 'right', render: (f) => serviceCount(f) || <span className="ui-muted">0</span> },
              { key: 'app', header: 'App', render: (f) => (f.devices?.length ? <Badge tone="info" dot>Active {timeAgo(f.devices[0].lastActive)}</Badge> : <Badge tone="neutral">No app</Badge>) },
              { key: 'joined', header: 'Joined', render: (f) => <span className="ui-muted">{formatDate(f.createdAt)}</span> },
            ]}
          />
          {total > PAGE_SIZE && (
            <div className="ui-row ui-row--between" style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid var(--ui-border)', fontSize: '0.8rem', color: 'var(--ui-text-3)' }}>
              <span>
                {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {formatNumber(total)} farmers
              </span>
              <span className="ui-row" style={{ gap: 4 }}>
                <Button size="sm" variant="secondary" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <span style={{ padding: '0 0.5rem', fontWeight: 600, color: 'var(--ui-text-2)' }}>
                  {page} / {pages}
                </span>
                <Button size="sm" variant="secondary" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </span>
            </div>
          )}
        </Card>
        </>
      )}

      {/* Dossier */}
      <SideDrawer
        open={Boolean(openId)}
        onClose={() => setOpenId(null)}
        width={600}
        title={dossier?.name || 'Farmer dossier'}
        subtitle={dossier ? `Registered ${formatDate(dossier.createdAt)} · ${dossier.id.slice(0, 8)}` : 'Loading…'}
        footer={
          dossier && (
            <>
              {canCall(dossier.phoneNumber) && (
                <a className="ui-btn ui-btn--secondary" href={`tel:${dossier.phoneNumber}`} style={{ marginRight: 'auto' }}>
                  <Phone size={15} /> Call farmer
                </a>
              )}
              {can('farmers.edit') && (
                <Button variant="primary" icon={Pencil} onClick={openEdit}>
                  Edit profile
                </Button>
              )}
            </>
          )
        }
      >
        {!dossier ? (
          <div className="ui-stack">
            <Skeleton height={80} radius={14} />
            <Skeleton height={160} radius={14} />
            <Skeleton height={220} radius={14} />
          </div>
        ) : (
          <div className="ui-stack" style={{ gap: '1rem' }}>
            <Card padded style={{ background: 'linear-gradient(135deg,#f0faf3,#fff)' }}>
              <div className="ui-row" style={{ gap: '0.9rem' }}>
                <Avatar name={dossier.name} size={52} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--ui-text)' }}>{dossier.name}</div>
                  <div className="ui-row" style={{ gap: 6, color: 'var(--ui-text-3)', fontSize: '0.8rem', marginTop: 2 }}>
                    <MapPin size={13} /> {[dossier.village, dossier.district, dossier.state].filter(Boolean).join(', ') || 'Location not set'}
                  </div>
                  <div className="ui-row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    {dossier.primaryCrop && <Badge tone="success">{dossier.primaryCrop}</Badge>}
                    {dossier.landAcres ? <Badge tone="neutral">{dossier.landAcres} acres</Badge> : null}
                    <Badge tone="info">{LANGUAGES[dossier.languageCode] || dossier.languageCode}</Badge>
                    {dossier.devices?.length ? <Badge tone="violet">App user</Badge> : null}
                  </div>
                </div>
              </div>
            </Card>

            <div className="ui-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: '0.6rem' }}>
              {[
                ['Orchard', dossier.orchardRequests?.length ?? 0],
                ['Fertilizer', dossier.fertilizerRequests?.length ?? 0],
                ['Disease', dossier.diseaseRequests?.length ?? 0],
                ['Labour', dossier.labourRequests?.length ?? 0],
              ].map(([label, n]) => (
                <Card key={label as string} padded style={{ textAlign: 'center', padding: '0.7rem' }}>
                  <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.3rem', color: 'var(--ui-text)' }}>{n}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--ui-text-3)' }}>{label}</div>
                </Card>
              ))}
            </div>

            <Tabs
              ariaLabel="Dossier sections"
              value={dossierTab}
              onChange={setDossierTab}
              items={[
                { key: 'overview', label: 'Profile' },
                { key: 'history', label: 'Service history', count: history.length },
                { key: 'records', label: 'Farm records' },
              ]}
            />

            {dossierTab === 'records' ? (
              <FarmRecordBook farmerId={dossier.id} />
            ) : dossierTab === 'overview' ? (
              <dl className="ui-dl">
                <dt>Phone</dt>
                <dd>{dossier.phoneNumber}</dd>
                <dt>Village</dt>
                <dd>{dossier.village || '—'}</dd>
                <dt>District</dt>
                <dd>{dossier.district || '—'}</dd>
                <dt>State</dt>
                <dd>{dossier.state || '—'}</dd>
                <dt>Land holding</dt>
                <dd>{dossier.landAcres ? `${dossier.landAcres} acres` : '—'}</dd>
                <dt>Primary crop</dt>
                <dd>{dossier.primaryCrop || '—'}</dd>
                <dt>App language</dt>
                <dd>{LANGUAGES[dossier.languageCode] || dossier.languageCode}</dd>
                <dt>Mobile app</dt>
                <dd>{dossier.devices?.length ? `${dossier.devices.length} device(s) · last active ${timeAgo(dossier.devices[0].lastActive)}` : 'Not installed'}</dd>
                <dt>Last updated</dt>
                <dd>{timeAgo(dossier.updatedAt)}</dd>
              </dl>
            ) : history.length === 0 ? (
              <EmptyState icon={Sprout} title="No service history yet" text="Requests the farmer raises in the app will appear here." />
            ) : (
              <Timeline
                items={history.map((h) => ({
                  id: h.id,
                  icon: h.icon,
                  color: h.color,
                  soft: h.soft,
                  title: h.title,
                  meta: [h.meta, formatDate(h.at)].filter(Boolean).join(' · '),
                  trailing: <StatusBadge status={h.status} />,
                }))}
              />
            )}
          </div>
        )}
      </SideDrawer>

      {/* Create / edit */}
      <Modal
        open={formMode !== null}
        onClose={() => !saving && setFormMode(null)}
        size="lg"
        title={formMode === 'create' ? 'Register a farmer' : `Edit ${dossier?.name ?? 'farmer'}`}
        description={formMode === 'create' ? 'The farmer can sign in to the Kissan Mithar app with this mobile number via OTP.' : 'Changes are recorded in the audit trail.'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormMode(null)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="farmer-form" loading={saving}>
              {formMode === 'create' ? 'Register farmer' : 'Save changes'}
            </Button>
          </>
        }
      >
        <form id="farmer-form" onSubmit={submit} className="ui-form-grid" noValidate>
          <Field label="Full name" required error={errors.name} htmlFor="f-name">
            <Input id="f-name" data-autofocus value={form.name} onChange={(e) => set('name', e.target.value)} aria-invalid={Boolean(errors.name)} placeholder="e.g. Ramesh Goud" />
          </Field>
          <Field label="Mobile number" required={formMode === 'create'} error={errors.phoneNumber} hint={formMode === 'edit' ? 'Phone numbers can’t be changed here' : undefined} htmlFor="f-phone">
            <Input id="f-phone" inputMode="tel" value={form.phoneNumber} disabled={formMode === 'edit'} onChange={(e) => set('phoneNumber', e.target.value)} aria-invalid={Boolean(errors.phoneNumber)} placeholder="98765 43210" />
          </Field>
          <Field label="Village" htmlFor="f-village">
            <Input id="f-village" value={form.village} onChange={(e) => set('village', e.target.value)} />
          </Field>
          <Field label="District" required error={errors.district} htmlFor="f-district">
            <Input id="f-district" list="f-districts" value={form.district} onChange={(e) => set('district', e.target.value)} aria-invalid={Boolean(errors.district)} />
            <datalist id="f-districts">
              {districts.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Field>
          <Field label="State" htmlFor="f-state">
            <Select id="f-state" value={form.state} onChange={(e) => set('state', e.target.value)}>
              {STATES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          </Field>
          <Field label="Land holding (acres)" error={errors.landAcres} htmlFor="f-land">
            <Input id="f-land" type="number" min={0} step={0.1} value={form.landAcres} onChange={(e) => set('landAcres', e.target.value)} />
          </Field>
          <Field label="Primary crop" htmlFor="f-crop">
            <Select id="f-crop" value={form.primaryCrop} onChange={(e) => set('primaryCrop', e.target.value)}>
              {CROPS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="App language" htmlFor="f-lang">
            <Select id="f-lang" value={form.languageCode} onChange={(e) => set('languageCode', e.target.value)}>
              {Object.entries(LANGUAGES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </Modal>
    </div>
  );
};

export default FarmersPage;
