import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Check, Pause, Play, RefreshCw, Wrench } from 'lucide-react';
import { VoiceClipsApi, type VoiceApproval, type VoiceClip, type VoiceReviewList } from '../../api/voiceClips.api.js';
import { Badge, Button, Card, Chips, EmptyState, Input, PageHeader, errorMessage, useToast } from '../../components/ui/index.js';

const LANGS: Record<string, string> = { te: 'Telugu', hi: 'Hindi', kn: 'Kannada', en: 'English' };
const STATUS: Record<VoiceApproval, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  approved: { label: 'OK', tone: 'success' },
  pending: { label: 'Not checked', tone: 'warning' },
  needs_fix: { label: 'Needs fix', tone: 'danger' },
};

type Filter = 'all' | VoiceApproval;

/**
 * Sidebar → Voice Clips: a native speaker listens to each spoken instruction of the app and
 * marks it OK or Needs fix. The app plays only OK clips; others show their words without voice.
 */
export const VoiceClipsPage: React.FC = () => {
  const toast = useToast();
  const [data, setData] = useState<VoiceReviewList | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('pending');
  const [lang, setLang] = useState<string>('all');
  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const urls = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await VoiceClipsApi.list());
    } catch (err) {
      toast.error('Could not load voice clips', errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    const kept = urls.current;
    return () => {
      audio.current?.pause();
      kept.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [load]);

  const play = async (clip: VoiceClip) => {
    audio.current?.pause();
    if (playing === clip.sha256) return setPlaying(null);
    try {
      let url = urls.current.get(clip.sha256);
      if (!url) {
        url = URL.createObjectURL(await VoiceClipsApi.audio(clip.sha256));
        urls.current.set(clip.sha256, url);
      }
      const el = new Audio(url);
      audio.current = el;
      el.onended = () => setPlaying(null);
      setPlaying(clip.sha256);
      await el.play();
    } catch (err) {
      setPlaying(null);
      toast.error('Could not play the clip', errorMessage(err));
    }
  };

  const decide = async (clip: VoiceClip, approval: VoiceApproval, why?: string) => {
    setBusy(clip.id);
    try {
      const updated = await VoiceClipsApi.review(clip.id, approval, clip.sha256, why);
      setData((d) => {
        if (!d) return d;
        const counts = { ...d.counts };
        counts[clip.approval]--;
        counts[updated.approval]++;
        return { ...d, counts, clips: d.clips.map((c) => (c.id === clip.id ? updated : c)) };
      });
      setFixing(null);
      setNote('');
    } catch (err) {
      toast.error('Could not save', errorMessage(err, 'The clip may have changed. Refresh and listen again.'));
    } finally {
      setBusy(null);
    }
  };

  const shown = useMemo(
    () => (data?.clips ?? []).filter((c) => (filter === 'all' || c.approval === filter) && (lang === 'all' || c.lang === lang)),
    [data, filter, lang],
  );
  const counts = data?.counts ?? { pending: 0, approved: 0, needs_fix: 0 };
  const total = counts.pending + counts.approved + counts.needs_fix;

  return (
    <div className="ui-page">
      <PageHeader
        icon={AudioLines}
        crumbs={['Administration', 'Voice Clips']}
        title="Voice Clips"
        subtitle="Listen to each spoken instruction of the farmer app. Only clips marked OK are played; the rest show their words without voice."
        actions={
          <Button variant="secondary" icon={RefreshCw} loading={loading} onClick={() => void load()}>
            Refresh
          </Button>
        }
      />

      <div className="ui-row" style={{ flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <Chips<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { key: 'pending', label: 'Not checked', count: counts.pending },
            { key: 'needs_fix', label: 'Needs fix', count: counts.needs_fix },
            { key: 'approved', label: 'OK', count: counts.approved },
            { key: 'all', label: 'All', count: total },
          ]}
        />
        <Chips<string>
          value={lang}
          onChange={setLang}
          options={[{ key: 'all', label: 'All languages' }, ...Object.entries(LANGS).map(([key, label]) => ({ key, label }))]}
        />
      </div>

      {!loading && shown.length === 0 ? (
        <EmptyState
          icon={AudioLines}
          title={total === 0 ? 'No clips published yet' : 'Nothing here'}
          text={total === 0 ? 'Clips appear here after they are published from the voice build.' : 'No clips match this filter.'}
        />
      ) : (
        <div style={{ display: 'grid', gap: '0.6rem' }}>
          {shown.map((clip) => (
            <Card key={clip.id} padded>
              <div className="ui-row" style={{ gap: '1rem', alignItems: 'center' }}>
                <Button
                  variant={playing === clip.sha256 ? 'primary' : 'soft'}
                  icon={playing === clip.sha256 ? Pause : Play}
                  iconOnly
                  aria-label={playing === clip.sha256 ? 'Stop' : 'Play'}
                  onClick={() => void play(clip)}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '1.05rem', lineHeight: 1.5 }}>{clip.text}</div>
                  <div className="ui-row" style={{ gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.5rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    <Badge tone={STATUS[clip.approval].tone} dot>
                      {STATUS[clip.approval].label}
                    </Badge>
                    <Badge>{LANGS[clip.lang] ?? clip.lang}</Badge>
                    <Badge tone={clip.source === 'tts' ? 'violet' : 'info'}>{clip.source === 'tts' ? 'Synthetic voice' : 'Recorded voice'}</Badge>
                    <span>{clip.prompt}</span>
                    <span>· {(clip.durationMs / 1000).toFixed(1)} s</span>
                    {clip.reviewedBy && <span>· checked by {clip.reviewedBy}</span>}
                  </div>
                  {clip.reviewNote && <div style={{ marginTop: '0.35rem', fontSize: '0.85rem' }}>Note: {clip.reviewNote}</div>}
                  {fixing === clip.id && (
                    <div className="ui-row" style={{ gap: '0.5rem', marginTop: '0.6rem' }}>
                      <Input autoFocus placeholder="What is wrong? (e.g. word mispronounced)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: 1 }} />
                      <Button variant="danger" loading={busy === clip.id} disabled={!note.trim()} onClick={() => void decide(clip, 'needs_fix', note.trim())}>
                        Save
                      </Button>
                      <Button variant="ghost" onClick={() => setFixing(null)}>
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
                {fixing !== clip.id && (
                  <div className="ui-row" style={{ gap: '0.4rem', flexShrink: 0 }}>
                    <Button variant="primary" size="sm" icon={Check} loading={busy === clip.id} disabled={clip.approval === 'approved'} onClick={() => void decide(clip, 'approved')}>
                      OK
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Wrench}
                      onClick={() => {
                        setFixing(clip.id);
                        setNote(clip.reviewNote ?? '');
                      }}
                    >
                      Needs fix
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
