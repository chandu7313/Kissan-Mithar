import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  HardHat,
  IndianRupee,
  MapPin,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Truck,
  UserCheck,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { LabourRequestItem, ServiceOperationsApi } from '../../api/serviceOperations.api.js';
import { LabourGroup, LabourGroupApi, LabourGroupInput, LabourGroupMeta, LabourGroupStatus } from '../../api/fieldAssets.api.js';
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
  Select,
  SideDrawer,
  Skeleton,
  StatusBadge,
  Table,
  Tabs,
  Textarea,
  errorMessage,
  formatDate,
  formatINR,
  humanize,
  timeAgo,
  useConfirm,
  useIntent,
  useToast,
} from '../../components/ui/index.js';

interface Props {
  onNavigateToMachinery?: () => void;
}

type RequestStatus = LabourRequestItem['status'];
const WORKFLOW: RequestStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'LABOURERS_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'];
const OPEN_STATUSES: RequestStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'LABOURERS_ASSIGNED', 'IN_PROGRESS'];
const GROUP_STATUS: Record<LabourGroupStatus, string> = { AVAILABLE: 'Available', BUSY: 'Deployed', INACTIVE: 'Inactive' };
const GROUP_IMAGES = ['/assets/labour_group_1.jpg', '/assets/labour_group_2.jpg', '/assets/labour_group_3.jpg'];

const EMPTY_GROUP: LabourGroupInput = {
  name: '',
  district: '',
  state: 'Telangana',
  workersCount: 10,
  wageType: 'Daily Wage',
  dailyWage: 500,
  crops: '',
  specialization: '',
  experienceYears: 3,
  leaderName: '',
  leaderPhone: '',
  status: 'AVAILABLE',
  village: '',
  notes: '',
};

const urgencyTone = (u: string) => (u === 'CRITICAL' ? 'danger' : u === 'URGENT' ? 'warning' : u === 'LOW' ? 'neutral' : 'info');

export const LabourAdminPage: React.FC<Props> = ({ onNavigateToMachinery }) => {
  const { can } = useAccess();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<'requests' | 'groups' | 'insights'>('requests');

  // bookings
  const [requests, setRequests] = useState<LabourRequestItem[]>([]);
  const [reqLoading, setReqLoading] = useState(true);
  const [reqStatus, setReqStatus] = useState<'OPEN' | 'ALL' | RequestStatus>('OPEN');
  const [reqSearch, setReqSearch] = useState('');
  const [selected, setSelected] = useState<LabourRequestItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);

  // groups
  const [groups, setGroups] = useState<LabourGroup[]>([]);
  const [groupMeta, setGroupMeta] = useState<LabourGroupMeta | null>(null);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupSearch, setGroupSearch] = useState('');
  const [groupStatus, setGroupStatus] = useState<'ALL' | LabourGroupStatus>('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LabourGroup | null>(null);
  const [form, setForm] = useState<LabourGroupInput>(EMPTY_GROUP);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const loadRequests = useCallback(async () => {
    setReqLoading(true);
    try {
      const res = await ServiceOperationsApi.listLabour({ limit: 200 });
      setRequests(res.data);
    } catch (err) {
      toast.error('Could not load labour bookings', errorMessage(err));
    } finally {
      setReqLoading(false);
    }
  }, [toast]);

  const loadGroups = useCallback(async () => {
    setGroupsLoading(true);
    try {
      const res = await LabourGroupApi.list();
      setGroups(res.data);
      setGroupMeta(res.meta);
    } catch (err) {
      toast.error('Could not load labour groups', errorMessage(err));
    } finally {
      setGroupsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadRequests();
    void loadGroups();
  }, [loadRequests, loadGroups]);

  const openCreate = useCallback(() => {
    setEditing(null);
    setForm(EMPTY_GROUP);
    setErrors({});
    setFormOpen(true);
    setTab('groups');
  }, []);
  useIntent('labour-groups:add', () => can('field_services.create') && openCreate());

  const openRequest = async (r: LabourRequestItem) => {
    setSelected(r);
    setDetailLoading(true);
    try {
      setSelected(await ServiceOperationsApi.getLabourRequestById(r.id));
    } catch (err) {
      toast.error('Could not load booking details', errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  };

  const changeStatus = async (next: RequestStatus) => {
    if (!selected) return;
    if (next === 'CANCELLED') {
      const ok = await confirm({ title: 'Cancel this booking?', message: `The farmer ${selected.farmer?.name} will be notified that the labour request was cancelled.`, confirmLabel: 'Cancel booking' });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await ServiceOperationsApi.updateLabourStatus(selected.id, next);
      const fresh = await ServiceOperationsApi.getLabourRequestById(selected.id);
      setSelected(fresh);
      setRequests((xs) => xs.map((x) => (x.id === fresh.id ? { ...x, status: fresh.status } : x)));
      toast.success('Booking updated', `Status changed to ${humanize(next)}`);
    } catch (err) {
      toast.error('Status update failed', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const assignGroup = async (g: LabourGroup) => {
    if (!selected) return;
    setBusy(true);
    try {
      await ServiceOperationsApi.addLabourAllocations(selected.id, [
        {
          labourerName: `${g.name} (${g.workersCount} workers)`,
          labourerPhone: g.leaderPhone,
          skillset: g.specialization || undefined,
          dailyWage: g.dailyWage ?? undefined,
          notes: `Labour group ${g.code} · leader ${g.leaderName}`,
          isConfirmed: true,
        },
      ]);
      if (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(selected.status)) {
        await ServiceOperationsApi.updateLabourStatus(selected.id, 'LABOURERS_ASSIGNED');
      }
      if (g.status === 'AVAILABLE' && (can('field_services.update_status') || can('field_services.edit'))) {
        await LabourGroupApi.update(g.id, { status: 'BUSY' });
      }
      const fresh = await ServiceOperationsApi.getLabourRequestById(selected.id);
      setSelected(fresh);
      setRequests((xs) => xs.map((x) => (x.id === fresh.id ? { ...x, status: fresh.status } : x)));
      setAssignOpen(false);
      toast.success(`${g.name} assigned`, `${g.workersCount} workers allocated to ${selected.farmer?.name}`);
      void loadGroups();
    } catch (err) {
      toast.error('Assignment failed', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const removeAllocation = async (allocationId: string, label: string) => {
    if (!selected) return;
    const ok = await confirm({ title: 'Remove allocation?', message: `${label} will be unassigned from this booking.`, confirmLabel: 'Remove' });
    if (!ok) return;
    try {
      await ServiceOperationsApi.removeLabourAllocation(selected.id, allocationId);
      setSelected(await ServiceOperationsApi.getLabourRequestById(selected.id));
      toast.success('Allocation removed');
    } catch (err) {
      toast.error('Could not remove allocation', errorMessage(err));
    }
  };

  // ---------------------------------------------------------------- groups CRUD
  const openEdit = (g: LabourGroup) => {
    setEditing(g);
    setForm({
      name: g.name,
      district: g.district,
      state: g.state,
      workersCount: g.workersCount,
      wageType: g.wageType,
      dailyWage: g.dailyWage,
      crops: g.crops || '',
      specialization: g.specialization || '',
      experienceYears: g.experienceYears,
      leaderName: g.leaderName,
      leaderPhone: g.leaderPhone,
      status: g.status,
      village: g.village || '',
      notes: g.notes || '',
    });
    setErrors({});
    setFormOpen(true);
  };

  const submitGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (form.name.trim().length < 2) errs.name = 'Enter the group name';
    if (form.district.trim().length < 2) errs.district = 'District is required';
    if (!(form.workersCount >= 1)) errs.workersCount = 'At least 1 worker';
    if (form.leaderName.trim().length < 2) errs.leaderName = 'Leader name is required';
    if (!/^(\+?91)?[6-9]\d{9}$/.test(form.leaderPhone.replace(/[\s-]/g, ''))) errs.leaderPhone = 'Enter a valid 10-digit mobile number';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    const payload: LabourGroupInput = {
      ...form,
      crops: form.crops || null,
      specialization: form.specialization || null,
      village: form.village || null,
      notes: form.notes || null,
      dailyWage: form.dailyWage || null,
    };
    try {
      if (editing) {
        await LabourGroupApi.update(editing.id, payload);
        toast.success('Labour group updated', form.name);
      } else {
        const created = await LabourGroupApi.create(payload);
        toast.success('Labour group registered', `${created.name} · ${created.code}`);
      }
      setFormOpen(false);
      void loadGroups();
    } catch (err) {
      toast.error(editing ? 'Update failed' : 'Could not register group', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const setGroupStatusFor = async (g: LabourGroup, s: LabourGroupStatus) => {
    try {
      await LabourGroupApi.update(g.id, { status: s });
      toast.success(`${g.name} marked ${GROUP_STATUS[s].toLowerCase()}`);
      void loadGroups();
    } catch (err) {
      toast.error('Status change failed', errorMessage(err));
    }
  };

  const removeGroup = async (g: LabourGroup) => {
    const ok = await confirm({ title: 'Remove labour group?', message: <><b>{g.name}</b> ({g.code}) will be permanently removed. Past booking allocations keep their record.</>, confirmLabel: 'Remove' });
    if (!ok) return;
    try {
      await LabourGroupApi.remove(g.id);
      toast.success('Labour group removed', g.name);
      void loadGroups();
    } catch (err) {
      toast.error('Could not remove group', errorMessage(err));
    }
  };

  // ---------------------------------------------------------------- derived
  const visibleRequests = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return requests.filter(
      (r) =>
        (reqStatus === 'ALL' || (reqStatus === 'OPEN' ? OPEN_STATUSES.includes(r.status) : r.status === reqStatus)) &&
        (!q || `${r.farmer?.name} ${r.farmer?.village} ${r.taskType} ${r.cropType}`.toLowerCase().includes(q))
    );
  }, [requests, reqStatus, reqSearch]);

  const visibleGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    return groups.filter((g) => (groupStatus === 'ALL' || g.status === groupStatus) && (!q || `${g.name} ${g.leaderName} ${g.district} ${g.specialization} ${g.crops}`.toLowerCase().includes(q)));
  }, [groups, groupSearch, groupStatus]);

  const openRequests = requests.filter((r) => OPEN_STATUSES.includes(r.status));
  const workersRequested = openRequests.reduce((a, r) => a + (r.labourersRequired || 0), 0);
  const wages = requests.filter((r) => r.dailyWage);
  const avgWage = wages.length ? Math.round(wages.reduce((a, r) => a + (r.dailyWage || 0), 0) / wages.length) : null;

  const byTask = useMemo(() => {
    const acc: Record<string, { n: number; wage: number; w: number }> = {};
    requests.forEach((r) => {
      const k = humanize(r.taskType);
      acc[k] = acc[k] || { n: 0, wage: 0, w: 0 };
      acc[k].n += 1;
      if (r.dailyWage) {
        acc[k].wage += r.dailyWage;
        acc[k].w += 1;
      }
    });
    return acc;
  }, [requests]);

  const statusCount = (s: RequestStatus) => requests.filter((r) => r.status === s).length;
  const nextStatuses = (s: RequestStatus): RequestStatus[] => {
    const i = WORKFLOW.indexOf(s);
    return i >= 0 && i < WORKFLOW.length - 1 ? [WORKFLOW[i + 1]] : [];
  };

  const set = <K extends keyof LabourGroupInput>(k: K, v: LabourGroupInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const stepIndex = selected ? WORKFLOW.indexOf(selected.status) : -1;
  const candidateGroups = useMemo(() => {
    if (!selected) return [];
    const d = selected.farmer?.district?.toLowerCase();
    return [...groups]
      .filter((g) => g.status !== 'INACTIVE')
      .sort((a, b) => Number(b.district.toLowerCase() === d) - Number(a.district.toLowerCase() === d) || Number(a.status !== 'AVAILABLE') - Number(b.status !== 'AVAILABLE') || b.rating - a.rating);
  }, [groups, selected]);

  return (
    <div className="ui-page">
      <PageHeader
        icon={HardHat}
        crumbs={['Field Operations', 'Farm Labour']}
        title="Labour Hub"
        subtitle="Match farmer labour bookings with verified labour groups and track every deployment."
        actions={
          <>
            {onNavigateToMachinery && (
              <Button variant="ghost" onClick={onNavigateToMachinery}>
                Machinery fleet
              </Button>
            )}
            <Button variant="secondary" icon={RefreshCw} onClick={() => { void loadRequests(); void loadGroups(); }}>
              Refresh
            </Button>
            {can('field_services.create') && (
              <Button variant="primary" icon={Plus} onClick={openCreate}>
                Register group
              </Button>
            )}
          </>
        }
      />

      <div className="ui-grid ui-grid--kpi">
        <KpiCard label="Open bookings" value={openRequests.length} icon={ClipboardList} color="#b45309" soft="#fff3d6" loading={reqLoading && !requests.length} onClick={() => { setTab('requests'); setReqStatus('OPEN'); }} />
        <KpiCard label="Workers requested" value={workersRequested} icon={Users} color="#2563eb" soft="#e6effd" loading={reqLoading && !requests.length} changeNote="across open bookings" changePct={undefined} />
        <KpiCard label="Group capacity" value={groupMeta ? `${groupMeta.byStatus.AVAILABLE?.workers ?? 0} / ${groupMeta.totalWorkers}` : '—'} icon={UserCheck} loading={!groupMeta} onClick={() => setTab('groups')} />
        <KpiCard label="Avg. offered wage" value={avgWage ? formatINR(avgWage) : '—'} icon={IndianRupee} color="#7c3aed" soft="#efe8fd" loading={reqLoading && !requests.length} onClick={() => setTab('insights')} />
      </div>

      <Card>
        <div style={{ padding: '0 1.25rem' }}>
          <Tabs
            ariaLabel="Labour views"
            value={tab}
            onChange={setTab}
            items={[
              { key: 'requests', label: 'Booking requests', count: requests.length, icon: ClipboardList },
              { key: 'groups', label: 'Labour groups', count: groups.length, icon: Users },
              { key: 'insights', label: 'Wage & demand insights', icon: BarChart3 },
            ]}
          />
        </div>

        {tab === 'requests' && (
          <>
            <div className="ui-toolbar" style={{ padding: '1rem 1.25rem 0.5rem' }}>
              <SearchInput value={reqSearch} onChange={setReqSearch} placeholder="Search farmer, village, task or crop" />
            </div>
            <div style={{ padding: '0.25rem 1.25rem 0.75rem' }}>
              <Chips
                value={reqStatus}
                onChange={setReqStatus}
                options={[
                  { key: 'OPEN', label: 'Open', count: openRequests.length },
                  { key: 'ALL', label: 'All', count: requests.length },
                  ...[...WORKFLOW, 'CANCELLED' as RequestStatus].map((s) => ({ key: s, label: humanize(s), count: statusCount(s) })),
                ]}
              />
            </div>
            <Table
              rows={visibleRequests}
              rowKey={(r) => r.id}
              loading={reqLoading && requests.length === 0}
              onRowClick={(r) => void openRequest(r)}
              initialSort={{ key: 'submitted', dir: 'desc' }}
              empty={{ title: 'No labour bookings match', text: 'Change the status filter or search term.', icon: ClipboardList }}
              columns={[
                {
                  key: 'farmer',
                  header: 'Farmer',
                  sortValue: (r) => r.farmer?.name,
                  render: (r) => (
                    <div>
                      <div className="ui-cell-primary">{r.farmer?.name}</div>
                      <div className="ui-cell-sub">{[r.farmer?.village, r.farmer?.district].filter(Boolean).join(', ')}</div>
                    </div>
                  ),
                },
                { key: 'task', header: 'Task', sortValue: (r) => r.taskType, render: (r) => (<div><div>{humanize(r.taskType)}</div><div className="ui-cell-sub">{r.cropType || '—'} · {r.landAcres ?? '—'} ac</div></div>) },
                { key: 'workers', header: 'Workers', align: 'right', sortValue: (r) => r.labourersRequired, render: (r) => r.labourersRequired },
                { key: 'wage', header: 'Wage / day', align: 'right', sortValue: (r) => r.dailyWage ?? 0, render: (r) => formatINR(r.dailyWage) },
                { key: 'start', header: 'Starts', sortValue: (r) => r.preferredStartDate ?? '', render: (r) => formatDate(r.preferredStartDate) },
                { key: 'urgency', header: 'Urgency', sortValue: (r) => r.urgency, render: (r) => <Badge tone={urgencyTone(r.urgency) as any}>{humanize(r.urgency)}</Badge> },
                { key: 'status', header: 'Status', sortValue: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
                { key: 'submitted', header: 'Received', sortValue: (r) => r.submittedAt, render: (r) => <span className="ui-muted">{timeAgo(r.submittedAt)}</span> },
              ]}
            />
          </>
        )}

        {tab === 'groups' && (
          <>
            <div className="ui-toolbar" style={{ padding: '1rem 1.25rem 0.5rem' }}>
              <SearchInput value={groupSearch} onChange={setGroupSearch} placeholder="Search group, leader, skill or crop" />
              <Chips
                value={groupStatus}
                onChange={setGroupStatus}
                options={[
                  { key: 'ALL', label: 'All', count: groups.length },
                  ...(Object.keys(GROUP_STATUS) as LabourGroupStatus[]).map((s) => ({ key: s, label: GROUP_STATUS[s], count: groupMeta?.byStatus[s]?.groups ?? 0 })),
                ]}
              />
            </div>
            {groupsLoading && groups.length === 0 ? (
              <div className="ui-grid ui-grid--cards" style={{ padding: '0.5rem 1.25rem 1.25rem' }}>
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} height={260} radius={16} />
                ))}
              </div>
            ) : visibleGroups.length === 0 ? (
              <EmptyState
                icon={Users}
                title={groups.length ? 'No groups match these filters' : 'No labour groups registered'}
                text={groups.length ? undefined : 'Register verified labour teams so bookings can be fulfilled quickly.'}
                action={!groups.length && can('field_services.create') ? <Button variant="primary" icon={Plus} onClick={openCreate}>Register group</Button> : undefined}
              />
            ) : (
              <div className="ui-grid ui-grid--cards" style={{ padding: '0.5rem 1.25rem 1.25rem' }}>
                {visibleGroups.map((g, i) => (
                  <Card key={g.id} style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ height: 112, position: 'relative', background: `linear-gradient(180deg, transparent 30%, rgba(0,0,0,0.55)), url(${GROUP_IMAGES[i % GROUP_IMAGES.length]}) center/cover` }}>
                      <span style={{ position: 'absolute', top: 10, left: 10 }}>
                        <Badge tone={g.status === 'AVAILABLE' ? 'success' : g.status === 'BUSY' ? 'info' : 'neutral'} dot>
                          {GROUP_STATUS[g.status]}
                        </Badge>
                      </span>
                      <span style={{ position: 'absolute', bottom: 8, left: 12, color: '#fff', fontWeight: 800, fontSize: '1.4rem', fontFamily: 'var(--font-heading)' }}>
                        {g.workersCount} <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>workers</span>
                      </span>
                      <span style={{ position: 'absolute', top: 6, right: 6, background: '#fff', borderRadius: 10 }}>
                        <Dropdown
                          width={210}
                          trigger={(p) => (
                            <Button variant="ghost" size="sm" iconOnly icon={MoreVertical} {...p}>
                              Actions for {g.name}
                            </Button>
                          )}
                        >
                          {(close) => (
                            <>
                              <a className="ui-menu-item" href={`tel:${g.leaderPhone}`} onClick={close}>
                                <Phone size={15} /> Call leader
                              </a>
                              {can('field_services.edit') && (
                                <button className="ui-menu-item" onClick={() => { close(); openEdit(g); }}>
                                  <Pencil size={15} /> Edit group
                                </button>
                              )}
                              {(can('field_services.update_status') || can('field_services.edit')) &&
                                (Object.keys(GROUP_STATUS) as LabourGroupStatus[])
                                  .filter((s) => s !== g.status)
                                  .map((s) => (
                                    <button key={s} className="ui-menu-item" onClick={() => { close(); void setGroupStatusFor(g, s); }}>
                                      <CheckCircle2 size={15} /> Mark {GROUP_STATUS[s].toLowerCase()}
                                    </button>
                                  ))}
                              {can('field_services.delete') && (
                                <>
                                  <div className="ui-menu-sep" />
                                  <button className="ui-menu-item ui-menu-item--danger" onClick={() => { close(); void removeGroup(g); }}>
                                    <Trash2 size={15} /> Remove group
                                  </button>
                                </>
                              )}
                            </>
                          )}
                        </Dropdown>
                      </span>
                    </div>
                    <div style={{ padding: '0.9rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.4rem', flex: 1 }}>
                      <div className="ui-row ui-row--between">
                        <div style={{ fontWeight: 750, color: 'var(--ui-text)' }}>{g.name}</div>
                        {g.rating > 0 && (
                          <span className="ui-row" style={{ gap: 3, fontSize: '0.78rem', fontWeight: 700, color: '#b45309' }}>
                            <Star size={13} fill="#f59e0b" color="#f59e0b" /> {g.rating.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--ui-text-3)' }}>
                        {g.code} · {g.experienceYears} yrs experience
                      </div>
                      {g.specialization && <div style={{ fontSize: '0.8rem', color: 'var(--ui-text-2)' }}>{g.specialization}</div>}
                      {g.crops && (
                        <div className="ui-row" style={{ flexWrap: 'wrap', gap: 4 }}>
                          {g.crops.split(',').map((c) => (
                            <Badge key={c} tone="success">{c.trim()}</Badge>
                          ))}
                        </div>
                      )}
                      <div className="ui-row" style={{ gap: 5, fontSize: '0.78rem', color: 'var(--ui-text-3)' }}>
                        <MapPin size={13} /> {[g.village, g.district].filter(Boolean).join(', ')}
                      </div>
                      <div className="ui-row ui-row--between" style={{ marginTop: 'auto', paddingTop: '0.6rem', borderTop: '1px solid var(--ui-border)' }}>
                        <div>
                          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, color: 'var(--ui-text)' }}>{formatINR(g.dailyWage)}</span>
                          <span style={{ fontSize: '0.74rem', color: 'var(--ui-text-3)' }}> {g.wageType === 'Daily Wage' ? '/ day' : `· ${g.wageType}`}</span>
                        </div>
                        <a className="ui-btn ui-btn--soft ui-btn--sm" href={`tel:${g.leaderPhone}`}>
                          <Phone size={13} /> {g.leaderName.split(' ')[0]}
                        </a>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'insights' && (
          <div className="ui-grid ui-grid--3" style={{ padding: '1.25rem' }}>
            <Card padded>
              <h3 className="ui-card__title" style={{ marginBottom: '1rem' }}>Demand by task</h3>
              {requests.length ? (
                <DonutChart ariaLabel="Bookings by task" centerLabel="bookings" segments={Object.entries(byTask).map(([label, v]) => ({ label, value: v.n }))} />
              ) : (
                <EmptyState title="No bookings yet" />
              )}
            </Card>
            <Card padded>
              <h3 className="ui-card__title" style={{ marginBottom: '1rem' }}>Average offered wage by task</h3>
              <BarList
                ariaLabel="Average wage by task"
                format={(v) => formatINR(v)}
                items={Object.entries(byTask)
                  .filter(([, v]) => v.w)
                  .map(([label, v]) => ({ label, value: Math.round(v.wage / v.w) }))
                  .sort((a, b) => b.value - a.value)}
              />
            </Card>
            <Card padded>
              <h3 className="ui-card__title" style={{ marginBottom: '1rem' }}>Pipeline</h3>
              <BarList ariaLabel="Bookings by status" items={[...WORKFLOW, 'CANCELLED' as RequestStatus].map((s) => ({ label: humanize(s), value: statusCount(s) }))} />
            </Card>
          </div>
        )}
      </Card>

      {/* Booking detail drawer */}
      <SideDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `${humanize(selected.taskType)} · ${selected.farmer?.name}` : ''}
        subtitle={selected ? `Booking received ${timeAgo(selected.submittedAt)}` : undefined}
        width={560}
        footer={
          selected && (
            <>
              {can('field_services.update_status') && OPEN_STATUSES.includes(selected.status) && (
                <Button variant="ghost" onClick={() => void changeStatus('CANCELLED')} disabled={busy} style={{ marginRight: 'auto', color: 'var(--ui-danger)' }}>
                  Cancel booking
                </Button>
              )}
              {can('field_services.assign') && OPEN_STATUSES.includes(selected.status) && (
                <Button variant="secondary" icon={Users} onClick={() => setAssignOpen(true)} disabled={busy}>
                  Assign group
                </Button>
              )}
              {can('field_services.update_status') &&
                nextStatuses(selected.status).map((s) => (
                  <Button key={s} variant="primary" onClick={() => void changeStatus(s)} loading={busy}>
                    Move to {humanize(s)}
                  </Button>
                ))}
            </>
          )
        }
      >
        {selected && (
          <div className="ui-stack" style={{ gap: '1.1rem' }}>
            {/* Workflow stepper */}
            <div>
              <div className="ui-row" style={{ gap: 4 }}>
                {WORKFLOW.map((s, i) => (
                  <div key={s} style={{ flex: 1 }} title={humanize(s)}>
                    <div style={{ height: 6, borderRadius: 999, background: selected.status === 'CANCELLED' ? '#fecaca' : i <= stepIndex ? 'var(--ui-brand)' : 'var(--ui-surface-3)' }} />
                  </div>
                ))}
              </div>
              <div className="ui-row ui-row--between" style={{ marginTop: 6, fontSize: '0.74rem', color: 'var(--ui-text-3)' }}>
                <span>Submitted</span>
                <StatusBadge status={selected.status} />
                <span>Completed</span>
              </div>
            </div>

            <Card padded style={{ background: 'var(--ui-surface-2)' }}>
              <div className="ui-row ui-row--between">
                <div>
                  <div className="ui-cell-primary">{selected.farmer?.name}</div>
                  <div className="ui-cell-sub">{[selected.farmer?.village, selected.farmer?.district].filter(Boolean).join(', ')}</div>
                </div>
                {selected.farmer?.phoneNumber && !selected.farmer.phoneNumber.includes('•') && (
                  <a className="ui-btn ui-btn--soft ui-btn--sm" href={`tel:${selected.farmer.phoneNumber}`}>
                    <Phone size={13} /> Call farmer
                  </a>
                )}
              </div>
            </Card>

            <dl className="ui-dl">
              <dt>Task</dt>
              <dd>{humanize(selected.taskType)}</dd>
              <dt>Crop / land</dt>
              <dd>{selected.cropType || '—'} · {selected.landAcres ?? '—'} acres</dd>
              <dt>Workers needed</dt>
              <dd>{selected.labourersRequired}</dd>
              <dt>Dates</dt>
              <dd className="ui-row" style={{ gap: 5 }}>
                <CalendarDays size={14} /> {formatDate(selected.preferredStartDate)} {selected.durationDays ? `· ${selected.durationDays} days` : ''}
              </dd>
              <dt>Offered wage</dt>
              <dd>{formatINR(selected.dailyWage)} / day {selected.totalBudget ? `· budget ${formatINR(selected.totalBudget)}` : ''}</dd>
              <dt>Urgency</dt>
              <dd><Badge tone={urgencyTone(selected.urgency) as any}>{humanize(selected.urgency)}</Badge></dd>
            </dl>

            <div className="ui-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              <Badge tone={selected.mealsProvided ? 'success' : 'neutral'}><Utensils size={11} /> Meals {selected.mealsProvided ? 'provided' : 'not provided'}</Badge>
              <Badge tone={selected.transportProvided ? 'success' : 'neutral'}><Truck size={11} /> Transport {selected.transportProvided ? 'provided' : 'not provided'}</Badge>
            </div>

            {(selected.taskDescription || selected.specialRequirements || selected.voiceText) && (
              <div>
                <div className="ui-field__label" style={{ marginBottom: 4 }}>Farmer's notes</div>
                <div style={{ fontSize: '0.86rem', color: 'var(--ui-text-2)', lineHeight: 1.55 }}>
                  {selected.taskDescription}
                  {selected.specialRequirements && <div style={{ marginTop: 6 }}><b>Requirements:</b> {selected.specialRequirements}</div>}
                  {selected.voiceText && <div style={{ marginTop: 6, fontStyle: 'italic' }}>“{selected.voiceText}”</div>}
                </div>
              </div>
            )}

            <div>
              <div className="ui-row ui-row--between" style={{ marginBottom: 6 }}>
                <div className="ui-field__label">Allocated labour</div>
                {detailLoading && <span className="ui-muted" style={{ fontSize: '0.74rem' }}>Loading…</span>}
              </div>
              {selected.allocations && selected.allocations.length > 0 ? (
                <div className="ui-stack" style={{ gap: '0.5rem' }}>
                  {selected.allocations.map((a) => (
                    <div key={a.id} className="ui-row" style={{ padding: '0.6rem 0.75rem', border: '1px solid var(--ui-border)', borderRadius: 10 }}>
                      <UserCheck size={16} color="var(--ui-brand)" />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 650, fontSize: '0.84rem' }}>{a.labourerName}</div>
                        <div className="ui-cell-sub">{[a.skillset, a.dailyWage ? `${formatINR(a.dailyWage)}/day` : null, a.notes].filter(Boolean).join(' · ')}</div>
                      </div>
                      {can('field_services.assign') && (
                        <Button variant="ghost" size="sm" iconOnly icon={X} onClick={() => void removeAllocation(a.id, a.labourerName)}>
                          Remove allocation
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="ui-muted" style={{ fontSize: '0.82rem' }}>No labour assigned yet.</div>
              )}
            </div>
          </div>
        )}
      </SideDrawer>

      {/* Assign group */}
      <Modal open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign a labour group" description={selected ? `${selected.labourersRequired} workers needed in ${selected.farmer?.district || 'the farmer’s district'}` : undefined} size="lg">
        {candidateGroups.length === 0 ? (
          <EmptyState icon={Users} title="No labour groups available" text="Register a labour group first." />
        ) : (
          <div className="ui-stack" style={{ gap: '0.6rem' }}>
            {candidateGroups.map((g) => {
              const local = g.district.toLowerCase() === selected?.farmer?.district?.toLowerCase();
              const enough = selected ? g.workersCount >= selected.labourersRequired : true;
              return (
                <div key={g.id} className="ui-row" style={{ padding: '0.75rem 0.9rem', border: '1px solid var(--ui-border)', borderRadius: 12, gap: '0.8rem' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ui-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <b style={{ color: 'var(--ui-text)' }}>{g.name}</b>
                      {local && <Badge tone="success">Same district</Badge>}
                      {g.status === 'BUSY' && <Badge tone="info">Currently deployed</Badge>}
                      {!enough && <Badge tone="warning">Only {g.workersCount} workers</Badge>}
                    </div>
                    <div className="ui-cell-sub">
                      {g.district} · {g.workersCount} workers · {formatINR(g.dailyWage)}/day · {g.specialization || 'General farm work'}
                    </div>
                  </div>
                  <Button variant={g.status === 'AVAILABLE' ? 'primary' : 'secondary'} size="sm" onClick={() => void assignGroup(g)} loading={busy}>
                    Assign
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      {/* Group form */}
      <Modal
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        size="lg"
        title={editing ? `Edit ${editing.name}` : 'Register a labour group'}
        description={editing ? editing.code : 'Verified teams can be assigned to farmer labour bookings.'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="group-form" loading={saving}>
              {editing ? 'Save changes' : 'Register group'}
            </Button>
          </>
        }
      >
        <form id="group-form" onSubmit={submitGroup} className="ui-form-grid" noValidate>
          <Field label="Group name" required error={errors.name} className="span-2" htmlFor="g-name">
            <Input id="g-name" data-autofocus value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Sri Laxmi Labour Group" aria-invalid={Boolean(errors.name)} />
          </Field>
          <Field label="Leader name" required error={errors.leaderName} htmlFor="g-leader">
            <Input id="g-leader" value={form.leaderName} onChange={(e) => set('leaderName', e.target.value)} aria-invalid={Boolean(errors.leaderName)} />
          </Field>
          <Field label="Leader mobile" required error={errors.leaderPhone} htmlFor="g-phone">
            <Input id="g-phone" inputMode="tel" value={form.leaderPhone} onChange={(e) => set('leaderPhone', e.target.value)} placeholder="98480 34211" aria-invalid={Boolean(errors.leaderPhone)} />
          </Field>
          <Field label="Number of workers" required error={errors.workersCount} htmlFor="g-workers">
            <Input id="g-workers" type="number" min={1} value={form.workersCount} onChange={(e) => set('workersCount', Number(e.target.value))} />
          </Field>
          <Field label="Experience (years)" htmlFor="g-exp">
            <Input id="g-exp" type="number" min={0} value={form.experienceYears} onChange={(e) => set('experienceYears', Number(e.target.value))} />
          </Field>
          <Field label="Wage type" htmlFor="g-wtype">
            <Select id="g-wtype" value={form.wageType} onChange={(e) => set('wageType', e.target.value as LabourGroupInput['wageType'])}>
              <option>Daily Wage</option>
              <option>Piece Rate</option>
              <option>Contract</option>
            </Select>
          </Field>
          <Field label="Wage per worker (₹/day)" htmlFor="g-wage">
            <Input id="g-wage" type="number" min={0} step={10} value={form.dailyWage ?? ''} onChange={(e) => set('dailyWage', Number(e.target.value))} />
          </Field>
          <Field label="Village / mandal" htmlFor="g-village">
            <Input id="g-village" value={form.village ?? ''} onChange={(e) => set('village', e.target.value)} />
          </Field>
          <Field label="District" required error={errors.district} htmlFor="g-district">
            <Input id="g-district" list="g-districts" value={form.district} onChange={(e) => set('district', e.target.value)} aria-invalid={Boolean(errors.district)} />
            <datalist id="g-districts">
              {groupMeta?.districts.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Field>
          <Field label="Specialisation" hint="e.g. Transplanting, Harvesting, Spraying" className="span-2" htmlFor="g-spec">
            <Input id="g-spec" value={form.specialization ?? ''} onChange={(e) => set('specialization', e.target.value)} />
          </Field>
          <Field label="Crops handled" hint="Comma separated" className="span-2" htmlFor="g-crops">
            <Input id="g-crops" value={form.crops ?? ''} onChange={(e) => set('crops', e.target.value)} placeholder="Paddy, Cotton, Maize" />
          </Field>
          <Field label="Status" htmlFor="g-status">
            <Select id="g-status" value={form.status} onChange={(e) => set('status', e.target.value as LabourGroupStatus)}>
              {(Object.keys(GROUP_STATUS) as LabourGroupStatus[]).map((s) => (
                <option key={s} value={s}>
                  {GROUP_STATUS[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Internal notes" className="span-2" htmlFor="g-notes">
            <Textarea id="g-notes" value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} rows={3} />
          </Field>
        </form>
      </Modal>
    </div>
  );
};

export default LabourAdminPage;
