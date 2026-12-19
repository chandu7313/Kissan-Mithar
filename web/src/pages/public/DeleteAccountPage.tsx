import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { COMPANY } from '../../config/company';
import { PublicNavbar } from '../../components/layout/PublicNavbar';
import { SiteFooter } from '../../components/public/SiteFooter';
import './PublicPages.css';

interface DeleteAccountPageProps {
  onNavigateHome: () => void;
  onAdminLogin?: () => void;
  onNavigateSection?: (sectionId: string) => void;
  onNavigateService?: (slug: string) => void;
}

interface DeletionSuccess {
  deletionReference: string;
  deletedAt: string;
  retainedNotice: string;
}

export const DeleteAccountPage: React.FC<DeleteAccountPageProps> = ({
  onNavigateHome,
  onAdminLogin,
  onNavigateSection,
  onNavigateService,
}) => {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [step, setStep] = useState<'phone' | 'verify' | 'done'>('phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DeletionSuccess | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `Delete Account | ${COMPANY.brand}`;
  }, []);

  const cleanPhone = phone.replace(/\D/g, '').slice(-10);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{10}$/.test(cleanPhone)) {
      setError('Please enter the 10-digit mobile number linked to your Kissan Mithar account.');
      return;
    }
    setBusy(true);
    try {
      await apiClient.post('/auth/account-deletion/send-otp', { phoneNumber: cleanPhone });
      setStep('verify');
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          'Could not send verification code. Please check your number and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Please enter the 6-digit OTP sent to your mobile number.');
      return;
    }
    if (!confirmed) {
      setError('Please confirm that you understand account deletion is permanent.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiClient.post('/auth/account-deletion/confirm', {
        phoneNumber: cleanPhone,
        otp: otp.trim(),
        confirmPermanentDeletion: true,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      const data = res.data?.data;
      setResult({
        deletionReference: data?.deletionReference || 'COMPLETED',
        deletedAt: data?.deletedAt || new Date().toISOString(),
        retainedNotice:
          data?.retainedNotice ||
          'Your personal account data has been permanently deleted.',
      });
      setStep('done');
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          'Could not verify code or complete deletion. Contact info@kissanmithar.com for assistance.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="km-page">
      <PublicNavbar
        onAdminLogin={onAdminLogin}
        transparent={false}
        onNavigateSection={onNavigateSection}
        activeBottomTab="home"
        onNavigateService={onNavigateService}
      />

      <main className="km-page-main km-legal">
        <p className="km-kicker">Account &amp; Data Deletion</p>
        <h1>Delete Your Kissan Mithar Account</h1>
        <p className="km-legal-intro">
          You can permanently delete your {COMPANY.brand} farmer account and associated personal
          data directly in the mobile app (<strong>Profile &rarr; Settings &rarr; Delete Account</strong>)
          or by verifying your registered mobile number below without reinstalling the app.
        </p>

        <section className="km-legal-body" aria-label="What happens when you delete your account">
          <h2>What is deleted immediately</h2>
          <ul>
            <li>Farmer profile (name, mobile number, village/mandal/district, GPS coordinates, and profile photo).</li>
            <li>KM 360 AI conversation history, saved farmer memory, and personal voice greeting clips in cloud storage.</li>
            <li>Farm Record Book entries, orchard planning drafts/requests, soil/fertilizer requests, crop disease requests, consultation bookings, and Agri Bazaar listings/requests.</li>
            <li>Active login sessions and registered notification device tokens.</li>
          </ul>

          <h2>What may be retained or requires review</h2>
          <ul>
            <li>Non-identifying security audit timestamps (with personal names, emails, and metadata redacted), retained up to 90 days for fraud and abuse prevention.</li>
            <li>Settled/paid financial order ledgers, if any exist on your account, must be retained under Indian tax and accounting rules and require support-assisted anonymization.</li>
          </ul>
        </section>

        {step === 'phone' && (
          <form onSubmit={handleSendOtp} style={{ marginTop: '1.5rem', maxWidth: 460 }}>
            <label htmlFor="delete-phone" style={{ display: 'block', fontWeight: 700, marginBottom: 6 }}>
              Registered 10-digit Mobile Number (+91)
            </label>
            <input
              id="delete-phone"
              type="tel"
              inputMode="numeric"
              maxLength={12}
              placeholder="10-digit mobile number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              style={{ width: '100%', padding: '12px 14px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 16 }}
              required
            />
            {error && <p style={{ color: '#b91c1c', marginTop: 10, fontWeight: 600 }}>{error}</p>}
            <button
              type="submit"
              disabled={busy}
              style={{
                marginTop: 14,
                padding: '12px 20px',
                borderRadius: 10,
                border: 'none',
                background: '#b91c1c',
                color: '#fff',
                fontWeight: 700,
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
            >
              {busy ? 'Sending code...' : 'Send Verification Code'}
            </button>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={handleConfirmDeletion} style={{ marginTop: '1.5rem', maxWidth: 460 }}>
            <p style={{ marginBottom: 12 }}>
              Enter the 6-digit verification code sent to <strong>+91 {cleanPhone}</strong>.
            </p>
            <label htmlFor="delete-otp" style={{ display: 'block', fontWeight: 700, marginBottom: 6 }}>
              6-Digit Verification Code (OTP)
            </label>
            <input
              id="delete-otp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="Enter 6-digit OTP"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              style={{ width: '100%', padding: '12px 14px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 16, letterSpacing: 3 }}
              required
            />
            <label htmlFor="delete-reason" style={{ display: 'block', fontWeight: 600, marginTop: 14, marginBottom: 6 }}>
              Reason for leaving (optional)
            </label>
            <input
              id="delete-reason"
              type="text"
              maxLength={200}
              placeholder="Optional feedback"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 15 }}
            />
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 14, fontSize: 14 }}>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>I understand that deleting my account permanently removes my farmer profile and associated records and cannot be undone.</span>
            </label>
            {error && <p style={{ color: '#b91c1c', marginTop: 10, fontWeight: 600 }}>{error}</p>}
            <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
              <button
                type="button"
                onClick={() => { setStep('phone'); setOtp(''); setError(null); }}
                style={{ padding: '12px 16px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 600, cursor: 'pointer' }}
              >
                Change Number
              </button>
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: '12px 20px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#b91c1c',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                {busy ? 'Deleting account...' : 'Permanently Delete Account'}
              </button>
            </div>
          </form>
        )}

        {step === 'done' && result && (
          <div style={{ marginTop: '1.5rem', padding: '18px 20px', borderRadius: 12, background: '#ecfdf5', border: '1px solid #86efac' }}>
            <h2 style={{ marginTop: 0, color: '#14532d' }}>Account Deleted</h2>
            <p><strong>Reference:</strong> {result.deletionReference}</p>
            <p>{result.retainedNotice}</p>
          </div>
        )}

        <div className="km-legal-help" style={{ marginTop: '2rem' }}>
          <strong>Need help or lost access to your mobile number?</strong>
          <p>
            Contact our Privacy / Grievance team at{' '}
            <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a> or{' '}
            <a href={`tel:${COMPANY.helplineTel}`}>{COMPANY.helplineDisplay}</a> ({COMPANY.supportHours}).
          </p>
        </div>
      </main>

      <SiteFooter onNavigateSection={onNavigateSection} onNavigateHome={onNavigateHome} />
    </div>
  );
};

export default DeleteAccountPage;
