import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  LayoutGrid,
  List,
  MapPin,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Star,
  Tractor,
  Trash2,
  Wrench,
} from 'lucide-react';
import { MachineryApi, MachineryAsset, MachineryInput, MachineryMeta, MachineryStatus } from '../../api/fieldAssets.api.js';
import { useAccess } from '../../context/AccessContext.js';
import {
  Badge,
  BarList,
  Button,
  Card,
  Chips,
  DonutChart,
  Dropdown,
  EmptyState,
  Field,
  Input,
  KpiCard,
  Modal,
  PageHeader,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  Textarea,
  errorMessage,
  formatINR,
  useConfirm,
  useIntent,
  useToast,
} from '../../components/ui/index.js';

interface Props {
  onNavigateToLabour?: () => void;
}

const CATEGORIES = ['Tractor', 'Harvester', 'Rotavator', 'Sprayer', 'Drone Sprayer', 'Seed Drill', 'Power Tiller', 'Other'];
const STATUS_META: Record<MachineryStatus, { label: string; color: string }> = {
  AVAILABLE: { label: 'Available', color: '#15803d' },
  RENTED: { label: 'Rented', color: '#2563eb' },
  MAINTENANCE: { label: 'Maintenance', color: '#f59e0b' },
  INACTIVE: { label: 'Inactive', color: '#94a3b8' },
};

const EMPTY_FORM: MachineryInput = {
  name: '',
  category: 'Tractor',
  district: '',
  state: 'Telangana',
  rate: 0,
  rateUnit: 'per Hour',
  horsepower: '',
  implementsAttached: '',
  yearModel: String(new Date().getFullYear()),
  ownerName: '',
  ownerPhone: '',
  operatorIncluded: true,
  status: 'AVAILABLE',
  village: '',
  notes: '',
};

const categoryImage = (c: string) => (/tractor|tiller|rotavator/i.test(c) ? '/assets/machinery_tractor.jpg' : null);

export const MachineryAdminPage: React.FC<Props> = ({ onNavigateToLabour }) => {
  const { can } = useAccess();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<'fleet' | 'insights'>('fleet');
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [items, setItems] = useState<MachineryAsset[]>([]);
  const [meta, setMeta] = useState<MachineryMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ALL' | MachineryStatus>('ALL');
  const [category, setCategory] = useState('ALL');
  const [district, setDistrict] = useState('ALL');
  const [editing, setEditing] = useState<MachineryAsset | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<MachineryInput>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await MachineryApi.list();
      setItems(res.data);
      setMeta(res.meta);
    } catch (err) {
      toast.error('Could not load machinery', errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = useCallback(() => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setFormOpen(true);
  }, []);
  useIntent('machinery:add', () => can('field_services.create') && openCreate());

  const openEdit = (m: MachineryAsset) => {
    setEditing(m);
    setForm({
      name: m.name,
      category: m.category,
      district: m.district,
      state: m.state,
      rate: m.rate,
      rateUnit: m.rateUnit,
      horsepower: m.horsepower || '',
      implementsAttached: m.implementsAttached || '',
      yearModel: m.yearModel || '',
      ownerName: m.ownerName,
      ownerPhone: m.ownerPhone,
      operatorIncluded: m.operatorIncluded,
      status: m.status,
      village: m.village || '',
      notes: m.notes || '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (form.name.trim().length < 2) e.name = 'Enter the machine name';
    if (form.district.trim().length < 2) e.district = 'District is required';
    if (!(form.rate > 0)) e.rate = 'Enter a rental rate above 0';
    if (form.ownerName.trim().length < 2) e.ownerName = 'Owner name is required';
    if (!/^(\+?91)?[6-9]\d{9}$/.test(form.ownerPhone.replace(/[\s-]/g, ''))) e.ownerPhone = 'Enter a valid 10-digit mobile number';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSaving(true);
    const payload: MachineryInput = {
      ...form,
      horsepower: form.horsepower || null,
      implementsAttached: form.implementsAttached || null,
      yearModel: form.yearModel || null,
      village: form.village || null,
      notes: form.notes || null,
    };
    try {
      if (editing) {
        const updated = await MachineryApi.update(editing.id, payload);
        setItems((xs) => xs.map((x) => (x.id === updated.id ? updated : x)));
        toast.success('Machinery updated', updated.name);
      } else {
        const created = await MachineryApi.create(payload);
        setItems((xs) => [created, ...xs]);
        toast.success('Machinery added to fleet', `${created.name} · ${created.code}`);
      }
      setFormOpen(false);
      void load();
    } catch (err) {
      toast.error(editing ? 'Update failed' : 'Could not add machinery', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const setMachineStatus = async (m: MachineryAsset, next: MachineryStatus) => {
    try {
      const updated = await MachineryApi.update(m.id, { status: next });
      setItems((xs) => xs.map((x) => (x.id === updated.id ? updated : x)));
      toast.success(`${m.name} marked ${STATUS_META[next].label.toLowerCase()}`);
      void load();
    } catch (err) {
      toast.error('Status change failed', errorMessage(err));
    }
  };

  const remove = async (m: MachineryAsset) => {
    const ok = await confirm({
      title: 'Remove machinery?',
      message: (
        <>
          <b>{m.name}</b> ({m.code}) will be permanently removed from the fleet registry. This cannot be undone.
        </>
      ),
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    try {
      await MachineryApi.remove(m.id);
      setItems((xs) => xs.filter((x) => x.id !== m.id));
      toast.success('Machinery removed', m.name);
      void load();
    } catch (err) {
      toast.error('Could not remove machinery', errorMessage(err));
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (m) =>
        (status === 'ALL' || m.status === status) &&
        (category === 'ALL' || m.category === category) &&
        (district === 'ALL' || m.district === district) &&
        (!q || `${m.name} ${m.code} ${m.ownerName} ${m.district} ${m.village ?? ''}`.toLowerCase().includes(q))
    );
  }, [items, search, status, category, district]);

  const avgRateByCategory = useMemo(() => {
    const acc: Record<string, { sum: number; n: number; unit: string }> = {};
    items.forEach((m) => {
      acc[m.category] = acc[m.category] || { sum: 0, n: 0, unit: m.rateUnit };
      acc[m.category].sum += m.rate;
      acc[m.category].n += 1;
    });
    return Object.entries(acc)
      .map(([label, v]) => ({ label, value: Math.round(v.sum / v.n), hint: v.unit }))
      .sort((a, b) => b.value - a.value);
  }, [items]);

  const actionsMenu = (m: MachineryAsset) => (
    <Dropdown
      width={220}
      trigger={(p) => (
        <Button variant="ghost" size="sm" iconOnly icon={MoreVertical} {...p} onClick={(e?: any) => { e?.stopPropagation?.(); p.onClick(); }}>
          Actions for {m.name}
        </Button>
      )}
    >
      {(close) => (
        <>
          <a className="ui-menu-item" href={`tel:${m.ownerPhone}`} onClick={close}>
            <Phone size={15} /> Call owner
          </a>
          {can('field_services.edit') && (
            <button className="ui-menu-item" onClick={() => { close(); openEdit(m); }}>
              <Pencil size={15} /> Edit details
            </button>
          )}
          {(can('field_services.update_status') || can('field_services.edit')) && (
            <>
              <div className="ui-menu-sep" />
              {(Object.keys(STATUS_META) as MachineryStatus[])
                .filter((s) => s !== m.status)
                .map((s) => (
                  <button key={s} className="ui-menu-item" onClick={() => { close(); void setMachineStatus(m, s); }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: STATUS_META[s].color }} /> Mark {STATUS_META[s].label.toLowerCase()}
                  </button>
                ))}
            </>
          )}
          {can('field_services.delete') && (
            <>
              <div className="ui-menu-sep" />
              <button className="ui-menu-item ui-menu-item--danger" onClick={() => { close(); void remove(m); }}>
                <Trash2 size={15} /> Remove from fleet
              </button>
            </>
          )}
        </>
      )}
    </Dropdown>
  );

  const set = <K extends keyof MachineryInput>(k: K, v: MachineryInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="ui-page">
      <PageHeader
        icon={Tractor}
        crumbs={['Field Operations', 'Farm Machinery']}
        title="Machinery Fleet"
        subtitle="Rentable tractors, harvesters, sprayers and drones available to farmers through Kissan Mithar."
        actions={
          <>
            {onNavigateToLabour && can('field_services.view') && (
              <Button variant="ghost" onClick={onNavigateToLabour}>
                Labour hub
              </Button>
            )}
            <Button variant="secondary" icon={RefreshCw} onClick={() => void load()} loading={loading && items.length > 0}>
              Refresh
            </Button>
            {can('field_services.create') && (
              <Button variant="primary" icon={Plus} onClick={openCreate}>
                Add machinery
              </Button>
            )}
          </>
        }
      />

      <div className="ui-grid ui-grid--kpi">
        <KpiCard label="Fleet size" value={meta?.total ?? '—'} icon={Tractor} loading={!meta} changePct={undefined} />
        <KpiCard label="Available now" value={meta?.byStatus.AVAILABLE ?? 0} icon={CheckCircle2} color="#15803d" soft="#e3f6e8" loading={!meta} onClick={() => { setTab('fleet'); setStatus('AVAILABLE'); }} />
        <KpiCard label="On rent" value={meta?.byStatus.RENTED ?? 0} icon={Clock} color="#2563eb" soft="#e6effd" loading={!meta} onClick={() => { setTab('fleet'); setStatus('RENTED'); }} />
        <KpiCard label="In maintenance" value={meta?.byStatus.MAINTENANCE ?? 0} icon={Wrench} color="#b45309" soft="#fff3d6" loading={!meta} onClick={() => { setTab('fleet'); setStatus('MAINTENANCE'); }} />
      </div>

      <Card>
        <div style={{ padding: '0 1.25rem' }}>
          <Tabs
            ariaLabel="Machinery views"
            value={tab}
            onChange={setTab}
            items={[
              { key: 'fleet', label: 'Fleet registry', count: items.length, icon: Tractor },
              { key: 'insights', label: 'Insights', icon: BarChart3 },
            ]}
          />
        </div>

        {tab === 'fleet' && (
          <>
            <div className="ui-toolbar" style={{ padding: '1rem 1.25rem 0.5rem' }}>
              <SearchInput value={search} onChange={setSearch} placeholder="Search machine, owner, code or village" />
              <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" style={{ width: 170 }}>
                <option value="ALL">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
              <Select value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="District" style={{ width: 170 }}>
                <option value="ALL">All districts</option>
                {meta?.districts.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </Select>
              <div style={{ marginLeft: 'auto' }}>
                <Segmented
                  ariaLabel="Layout"
                  value={view}
                  onChange={setView}
                  options={[
                    { key: 'grid', label: 'Cards' },
                    { key: 'table', label: 'Table' },
                  ]}
                />
              </div>
            </div>
            <div style={{ padding: '0.25rem 1.25rem 0.75rem' }}>
              <Chips
                value={status}
                onChange={setStatus}
                options={[
                  { key: 'ALL', label: 'All', count: items.length },
                  ...(Object.keys(STATUS_META) as MachineryStatus[]).map((s) => ({ key: s, label: STATUS_META[s].label, count: meta?.byStatus[s] ?? 0 })),
                ]}
              />
            </div>

            {loading && items.length === 0 ? (
              <div className="ui-grid ui-grid--cards" style={{ padding: '0 1.25rem 1.25rem' }}>
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} height={250} radius={16} />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={Tractor}
                title={items.length ? 'No machinery matches these filters' : 'No machinery registered yet'}
                text={items.length ? 'Clear the filters or try another search.' : 'Add the first tractor, harvester or drone to start taking rental requests.'}
                action={
                  items.length ? (
                    <Button variant="secondary" onClick={() => { setSearch(''); setStatus('ALL'); setCategory('ALL'); setDistrict('ALL'); }}>
                      Clear filters
                    </Button>
                  ) : can('field_services.create') ? (
                    <Button variant="primary" icon={Plus} onClick={openCreate}>
                      Add machinery
                    </Button>
                  ) : undefined
                }
              />
            ) : view === 'grid' ? (
              <div className="ui-grid ui-grid--cards" style={{ padding: '0 1.25rem 1.25rem' }}>
                {filtered.map((m) => {
                  const img = categoryImage(m.category);
                  return (
                    <Card key={m.id} style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                      <div
                        style={{
                          height: 128,
                          position: 'relative',
                          background: img ? `linear-gradient(180deg, transparent 40%, rgba(0,0,0,0.45)), url(${img}) center/cover` : 'linear-gradient(135deg,#e8f6ec,#cfe9d8)',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        {!img && <Tractor size={44} color="#15803d" strokeWidth={1.4} />}
                        <span style={{ position: 'absolute', top: 10, left: 10 }}>
                          <StatusBadge status={m.status} />
                        </span>
                        <span style={{ position: 'absolute', top: 6, right: 6, background: '#fff', borderRadius: 10 }}>{actionsMenu(m)}</span>
                      </div>
                      <div style={{ padding: '0.9rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.45rem', flex: 1 }}>
                        <div className="ui-row ui-row--between">
                          <Badge tone="neutral">{m.category}</Badge>
                          {m.rating > 0 && (
                            <span className="ui-row" style={{ gap: 3, fontSize: '0.78rem', fontWeight: 700, color: '#b45309' }}>
                              <Star size={13} fill="#f59e0b" color="#f59e0b" /> {m.rating.toFixed(1)}
                            </span>
                          )}
                        </div>
                        <div style={{ fontWeight: 750, color: 'var(--ui-text)', fontSize: '0.98rem', lineHeight: 1.25 }}>{m.name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--ui-text-3)' }}>
                          {m.code} {m.horsepower ? `· ${m.horsepower}` : ''} {m.yearModel ? `· ${m.yearModel}` : ''}
                        </div>
                        {m.implementsAttached && <div style={{ fontSize: '0.78rem', color: 'var(--ui-text-2)' }}>{m.implementsAttached}</div>}
                        <div className="ui-row" style={{ gap: 5, fontSize: '0.78rem', color: 'var(--ui-text-3)' }}>
                          <MapPin size={13} /> {[m.village, m.district].filter(Boolean).join(', ')}
                        </div>
                        <div className="ui-row ui-row--between" style={{ marginTop: 'auto', paddingTop: '0.6rem', borderTop: '1px solid var(--ui-border)' }}>
                          <div>
                            <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.1rem', color: 'var(--ui-text)' }}>{formatINR(m.rate)}</span>
                            <span style={{ fontSize: '0.74rem', color: 'var(--ui-text-3)' }}> {m.rateUnit}</span>
                          </div>
                          <a className="ui-btn ui-btn--soft ui-btn--sm" href={`tel:${m.ownerPhone}`} title={`Call ${m.ownerName}`}>
                            <Phone size={13} /> {m.ownerName.split(' ')[0]}
                          </a>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            ) : (
              <Table
                rows={filtered}
                rowKey={(m) => m.id}
                initialSort={{ key: 'name', dir: 'asc' }}
                columns={[
                  {
                    key: 'name',
                    header: 'Machine',
                    sortValue: (m) => m.name,
                    render: (m) => (
                      <div>
                        <div className="ui-cell-primary">{m.name}</div>
                        <div className="ui-cell-sub">
                          {m.code} · {m.category}
                        </div>
                      </div>
                    ),
                  },
                  { key: 'district', header: 'Location', sortValue: (m) => m.district, render: (m) => [m.village, m.district].filter(Boolean).join(', ') },
                  { key: 'owner', header: 'Owner', sortValue: (m) => m.ownerName, render: (m) => (<div><div>{m.ownerName}</div><div className="ui-cell-sub">{m.ownerPhone}</div></div>) },
                  { key: 'rate', header: 'Rate', align: 'right', sortValue: (m) => m.rate, render: (m) => `${formatINR(m.rate)} ${m.rateUnit.replace('per ', '/')}` },
                  { key: 'status', header: 'Status', sortValue: (m) => m.status, render: (m) => <StatusBadge status={m.status} /> },
                  { key: 'actions', header: '', align: 'right', render: (m) => actionsMenu(m) },
                ]}
              />
            )}
          </>
        )}

        {tab === 'insights' && (
          <div className="ui-grid ui-grid--3" style={{ padding: '1.25rem' }}>
            <Card padded>
              <h3 className="ui-card__title" style={{ marginBottom: '1rem' }}>Fleet status</h3>
              {meta && meta.total > 0 ? (
                <DonutChart
                  ariaLabel="Machinery by status"
                  centerLabel="machines"
                  segments={(Object.keys(STATUS_META) as MachineryStatus[]).map((s) => ({ label: STATUS_META[s].label, value: meta.byStatus[s] ?? 0, color: STATUS_META[s].color }))}
                />
              ) : (
                <EmptyState title="No fleet data" />
              )}
            </Card>
            <Card padded>
              <h3 className="ui-card__title" style={{ marginBottom: '1rem' }}>Machines by category</h3>
              <BarList ariaLabel="Machines by category" items={Object.entries(meta?.byCategory ?? {}).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)} />
            </Card>
            <Card padded>
              <h3 className="ui-card__title" style={{ marginBottom: '1rem' }}>Average rental rate</h3>
              <BarList ariaLabel="Average rate by category" items={avgRateByCategory} format={(v) => formatINR(v)} />
            </Card>
          </div>
        )}
      </Card>

      <Modal
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        size="lg"
        title={editing ? `Edit ${editing.name}` : 'Add machinery to the fleet'}
        description={editing ? editing.code : 'Registered machines become bookable by farmers and visible to the KM 360 assistant.'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="machinery-form" loading={saving}>
              {editing ? 'Save changes' : 'Add machinery'}
            </Button>
          </>
        }
      >
        <form id="machinery-form" onSubmit={submit} className="ui-form-grid" noValidate>
          <Field label="Machine name" required error={errors.name} className="span-2" htmlFor="m-name">
            <Input id="m-name" data-autofocus value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Mahindra 575 DI Tractor" aria-invalid={Boolean(errors.name)} />
          </Field>
          <Field label="Category" required htmlFor="m-cat">
            <Select id="m-cat" value={form.category} onChange={(e) => set('category', e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="m-status">
            <Select id="m-status" value={form.status} onChange={(e) => set('status', e.target.value as MachineryStatus)}>
              {(Object.keys(STATUS_META) as MachineryStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Rental rate (₹)" required error={errors.rate} htmlFor="m-rate">
            <Input id="m-rate" type="number" min={0} step={10} value={form.rate || ''} onChange={(e) => set('rate', Number(e.target.value))} aria-invalid={Boolean(errors.rate)} />
          </Field>
          <Field label="Rate unit" htmlFor="m-unit">
            <Select id="m-unit" value={form.rateUnit} onChange={(e) => set('rateUnit', e.target.value as MachineryInput['rateUnit'])}>
              <option>per Hour</option>
              <option>per Day</option>
              <option>per Acre</option>
            </Select>
          </Field>
          <Field label="Horsepower" hint="Optional" htmlFor="m-hp">
            <Input id="m-hp" value={form.horsepower ?? ''} onChange={(e) => set('horsepower', e.target.value)} placeholder="45 HP" />
          </Field>
          <Field label="Model year" htmlFor="m-year">
            <Input id="m-year" value={form.yearModel ?? ''} onChange={(e) => set('yearModel', e.target.value)} placeholder="2023" maxLength={4} />
          </Field>
          <Field label="Implements attached" className="span-2" htmlFor="m-impl">
            <Input id="m-impl" value={form.implementsAttached ?? ''} onChange={(e) => set('implementsAttached', e.target.value)} placeholder="Cultivator, Rotavator, MB Plough" />
          </Field>
          <Field label="Village / mandal" htmlFor="m-village">
            <Input id="m-village" value={form.village ?? ''} onChange={(e) => set('village', e.target.value)} />
          </Field>
          <Field label="District" required error={errors.district} htmlFor="m-district">
            <Input id="m-district" list="m-districts" value={form.district} onChange={(e) => set('district', e.target.value)} aria-invalid={Boolean(errors.district)} />
            <datalist id="m-districts">
              {meta?.districts.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Field>
          <Field label="Owner / operator name" required error={errors.ownerName} htmlFor="m-owner">
            <Input id="m-owner" value={form.ownerName} onChange={(e) => set('ownerName', e.target.value)} aria-invalid={Boolean(errors.ownerName)} />
          </Field>
          <Field label="Owner mobile" required error={errors.ownerPhone} htmlFor="m-phone">
            <Input id="m-phone" inputMode="tel" value={form.ownerPhone} onChange={(e) => set('ownerPhone', e.target.value)} placeholder="98480 11223" aria-invalid={Boolean(errors.ownerPhone)} />
          </Field>
          <div className="span-2 ui-row" style={{ justifyContent: 'space-between', padding: '0.6rem 0.8rem', borderRadius: 10, background: 'var(--ui-surface-2)' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.84rem', color: 'var(--ui-text)' }}>Operator included</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ui-text-3)' }}>A trained driver comes with the machine</div>
            </div>
            <Switch checked={form.operatorIncluded} onChange={(v) => set('operatorIncluded', v)} label="Operator included" />
          </div>
          <Field label="Internal notes" className="span-2" htmlFor="m-notes">
            <Textarea id="m-notes" value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} rows={3} />
          </Field>
        </form>
      </Modal>
    </div>
  );
};

export default MachineryAdminPage;
