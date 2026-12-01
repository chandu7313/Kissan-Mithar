import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  Search,
  MapPin,
  Compass,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Truck,
  ArrowRight,
  Filter,
  Plus,
  Edit2,
  Trash2,
  X,
  Upload,
  ChevronRight,
  AlertCircle,
  HelpCircle,
  Package,
  Layers,
  Phone,
  User,
  ShoppingBag,
  ExternalLink,
  ChevronDown,
  Menu,
  Sparkles,
  Info
} from 'lucide-react';
import { UserSession } from '../../types/index.js';
import {
  AgriBazaarApi,
  AgriProductListing,
  AgriProductRequest
} from '../../api/agriBazaar.api.js';
import { MobileBottomNav } from '../../components/layout/MobileBottomNav.js';
import { LanguageSelect } from '../../components/layout/LanguageSelect.js';
import './AgriBazaar.css';
import { useI18n, fmt } from '../../i18n';

interface AgriBazaarPageProps {
  session: UserSession | null;
  onNavigateHome: () => void;
  onAdminLogin?: () => void;
  onNavigateAdminDesk?: () => void;
}

type BazaarView =
  | 'home'
  | 'browse'
  | 'how-it-works'
  | 'about'
  | 'contact'
  | 'my-requests'
  | 'my-products';

const QUANTITY_UNITS = ['kg', 'quintal', 'tonne', 'crates', 'bags', 'boxes', 'pieces'];
const PRICE_UNITS = ['₹ / kg', '₹ / quintal', '₹ / tonne', '₹ / crate', '₹ / bag', '₹ / piece'];

const REQUEST_STATUS_STAGES = [
  { key: 'SUBMITTED', title: '1. Submitted', desc: 'Request logged with requirements & location' },
  { key: 'UNDER_REVIEW', title: '2. Under Review', desc: 'Kissan Mithar sourcing desk reviewing produce specs' },
  { key: 'SOURCING_IN_PROGRESS', title: '3. Sourcing in Progress', desc: 'Sourcing team checking registered grower network' },
  { key: 'SUPPLIER_IDENTIFIED', title: '4. Supplier Identified', desc: 'Matching grower produce shortlisted' },
  { key: 'VERIFICATION_IN_PROGRESS', title: '5. Verification in Progress', desc: 'Field agronomists verifying quantity & quality' },
  { key: 'PROCUREMENT_IN_PROGRESS', title: '6. Procurement in Progress', desc: 'Commercial agreement & loading scheduled' },
  { key: 'DELIVERY_IN_PROGRESS', title: '7. Delivery in Progress', desc: 'Produce in transit with managed freight' },
  { key: 'DELIVERED', title: '8. Delivered', desc: 'Produce received and verified at destination' },
];

export const AgriBazaarPage: React.FC<AgriBazaarPageProps> = ({
  session,
  onNavigateHome,
  onAdminLogin,
  onNavigateAdminDesk
}) => {
  const { m } = useI18n();
  const b = m.bazaar;
  /** Display label for a stored unit value ('kg', '₹ / kg'); the stored value itself stays English. */
  const unitLabel = (u?: string) => {
    if (!u) return '';
    const units = b.units as Record<string, string>;
    return u.replace(/[a-z]+/g, (w) => units[w] ?? w);
  };

  // Navigation State
  const [currentView, setCurrentView] = useState<BazaarView>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Header fit: labels differ a lot in length between languages, so instead of a fixed
  // breakpoint we measure. If the full nav doesn't fit on one line, switch the header to
  // the menu-button layout, and remember how wide it needed to be so we can switch back.
  const headerRowRef = useRef<HTMLDivElement>(null);
  const [compactHeader, setCompactHeader] = useState(false);
  const neededHeaderWidth = useRef(0);

  useLayoutEffect(() => {
    // New labels are on screen (the language bundle has loaded): measure the full layout again.
    neededHeaderWidth.current = 0;
    setCompactHeader(false);
  }, [m]);

  useLayoutEffect(() => {
    const row = headerRowRef.current;
    if (!row) return;
    const check = () => {
      const available = row.clientWidth;
      if (!compactHeader) {
        if (row.scrollWidth > available + 1) {
          neededHeaderWidth.current = row.scrollWidth;
          setCompactHeader(true);
        }
      } else if (neededHeaderWidth.current && available >= neededHeaderWidth.current) {
        setCompactHeader(false);
      }
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(row);
    return () => ro.disconnect();
  }, [compactHeader, m]);

  // User Identity (from session, or saved phone identifier for buyers/sellers)
  const [userPhone, setUserPhone] = useState<string>(() => {
    return session?.phoneNumber || localStorage.getItem('bz_user_phone') || '';
  });
  const [userName, setUserName] = useState<string>(() => {
    return session?.name || localStorage.getItem('bz_user_name') || '';
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authPhoneInput, setAuthPhoneInput] = useState('');
  const [authNameInput, setAuthNameInput] = useState('');

  // Browse Catalog State
  const [listings, setListings] = useState<AgriProductListing[]>([]);
  const [loadingListings, setLoadingListings] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStateFilter, setSelectedStateFilter] = useState('');
  const [selectedListingDetail, setSelectedListingDetail] = useState<AgriProductListing | null>(null);

  // Quick Request State
  const [quickForm, setQuickForm] = useState({
    productName: '',
    requiredQuantity: '',
    quantityUnit: 'tonne',
    deliveryLocation: '',
    expectedPrice: '',
    priceUnit: '₹ / tonne',
  });

  // Full Buyer Request Modal State
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [requestFormData, setRequestFormData] = useState({
    productName: '',
    variety: '',
    requiredQuantity: '',
    quantityUnit: 'tonne',
    expectedPrice: '',
    priceUnit: '₹ / tonne',
    locationName: '',
    village: '',
    district: '',
    state: '',
    pincode: '',
    latitude: undefined as number | undefined,
    longitude: undefined as number | undefined,
    photos: [] as string[],
    phoneNumber: userPhone,
  });
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestConfirmedData, setRequestConfirmedData] = useState<AgriProductRequest | null>(null);

  // Full Seller Product Modal State
  const [isSellerModalOpen, setIsSellerModalOpen] = useState(false);
  const [sellerFormData, setSellerFormData] = useState({
    id: undefined as string | undefined,
    productName: '',
    variety: '',
    minQuantity: '',
    maxQuantity: '',
    quantityUnit: 'tonne',
    price: '',
    priceUnit: '₹ / tonne',
    locationName: '',
    village: '',
    district: '',
    state: '',
    pincode: '',
    latitude: undefined as number | undefined,
    longitude: undefined as number | undefined,
    photos: [] as string[],
    phoneNumber: userPhone,
    notes: '',
  });
  const [submittingSeller, setSubmittingSeller] = useState(false);

  // Buyer My Requests State
  const [myRequests, setMyRequests] = useState<AgriProductRequest[]>([]);
  const [loadingMyRequests, setLoadingMyRequests] = useState(false);
  const [selectedTrackingRequest, setSelectedTrackingRequest] = useState<AgriProductRequest | null>(null);
  const [isEditRequestModalOpen, setIsEditRequestModalOpen] = useState(false);

  // Seller My Products State
  const [myProducts, setMyProducts] = useState<AgriProductListing[]>([]);
  const [loadingMyProducts, setLoadingMyProducts] = useState(false);

  // Feedback notifications
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Sync phone identity
  useEffect(() => {
    if (session?.phoneNumber) {
      setUserPhone(session.phoneNumber);
      setUserName(session.name);
    }
  }, [session]);

  // Load public catalog listings
  const loadListings = async () => {
    setLoadingListings(true);
    try {
      const res = await AgriBazaarApi.getListings({
        search: searchQuery || undefined,
        state: selectedStateFilter || undefined,
        limit: 30,
      });
      setListings(res.data || []);
    } catch (err) {
      console.error('Failed to load listings:', err);
    } finally {
      setLoadingListings(false);
    }
  };

  useEffect(() => {
    loadListings();
  }, [searchQuery, selectedStateFilter]);

  // Load user's buyer requests
  const loadMyRequests = async () => {
    if (!userPhone && !session?.userId) return;
    setLoadingMyRequests(true);
    try {
      const res = await AgriBazaarApi.getRequests({
        phoneNumber: userPhone || undefined,
        buyerId: session?.userId || undefined,
        limit: 50,
      });
      setMyRequests(res.data || []);
    } catch (err) {
      console.error('Failed to load user requests:', err);
    } finally {
      setLoadingMyRequests(false);
    }
  };

  // Load user's seller products
  const loadMyProducts = async () => {
    if (!userPhone && !session?.userId) return;
    setLoadingMyProducts(true);
    try {
      const res = await AgriBazaarApi.getListings({
        phoneNumber: userPhone || undefined,
        sellerId: session?.userId || undefined,
        limit: 50,
      });
      setMyProducts(res.data || []);
    } catch (err) {
      console.error('Failed to load seller products:', err);
    } finally {
      setLoadingMyProducts(false);
    }
  };

  useEffect(() => {
    if (currentView === 'my-requests') {
      loadMyRequests();
    } else if (currentView === 'my-products') {
      loadMyProducts();
    }
  }, [currentView, userPhone, session]);

  // Geolocation Handler
  const handleDetectLocation = (target: 'buyer' | 'seller' | 'quick') => {
    if (!navigator.geolocation) {
      alert(b.geolocationNotSupportedBrowserPlease);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        let formatted = `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;

        // Attempt reverse geocoding via OpenStreetMap
        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`
          );
          if (resp.ok) {
            const data = await resp.json();
            const addr = data.address || {};
            const town = addr.village || addr.town || addr.city || addr.suburb || '';
            const dist = addr.state_district || addr.county || '';
            const st = addr.state || '';
            const pin = addr.postcode || '';

            if (target === 'quick') {
              setQuickForm((prev) => ({
                ...prev,
                deliveryLocation: [town, dist, st].filter(Boolean).join(', '),
              }));
            } else if (target === 'buyer') {
              setRequestFormData((prev) => ({
                ...prev,
                locationName: [town, dist, st].filter(Boolean).join(', '),
                village: town,
                district: dist,
                state: st,
                pincode: pin,
                latitude,
                longitude,
              }));
            } else {
              setSellerFormData((prev) => ({
                ...prev,
                locationName: [town, dist, st].filter(Boolean).join(', '),
                village: town,
                district: dist,
                state: st,
                pincode: pin,
                latitude,
                longitude,
              }));
            }
            showToast(b.locationCoordinatesDetected);
            return;
          }
        } catch {
          // Fallback to coordinates
        }

        if (target === 'quick') {
          setQuickForm((prev) => ({ ...prev, deliveryLocation: formatted }));
        } else if (target === 'buyer') {
          setRequestFormData((prev) => ({
            ...prev,
            locationName: formatted,
            latitude,
            longitude,
          }));
        } else {
          setSellerFormData((prev) => ({
            ...prev,
            locationName: formatted,
            latitude,
            longitude,
          }));
        }
        showToast(b.locationCoordinatesDetected);
      },
      (error) => {
        console.warn('Geolocation error:', error);
        alert(b.couldNotAccessCurrentLocation);
      },
      { timeout: 8000 }
    );
  };

  // Photo Upload Handler
  const handleUploadPhoto = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'buyer' | 'seller'
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (file.size > 10 * 1024 * 1024) {
      alert(b.fileExceeds10mbLimitPlease);
      return;
    }

    try {
      showToast(b.uploadingPhoto);
      const photoUrl = await AgriBazaarApi.uploadPhoto(file);
      if (target === 'buyer') {
        setRequestFormData((prev) => ({
          ...prev,
          photos: [...prev.photos, photoUrl],
        }));
      } else {
        setSellerFormData((prev) => ({
          ...prev,
          photos: [...prev.photos, photoUrl],
        }));
      }
      showToast(b.photoUploaded);
    } catch (err) {
      console.error('Photo upload failed:', err);
      alert(b.photoUploadFailedPleaseTry);
    }
  };

  // Submit Quick Request -> Prefill Full Request Form
  const handleContinueQuickRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickForm.productName.trim()) {
      alert(b.pleaseEnterProductNameNeed);
      return;
    }
    if (!quickForm.requiredQuantity || Number(quickForm.requiredQuantity) <= 0) {
      alert(b.pleaseEnterValidRequiredQuantity);
      return;
    }

    setRequestFormData((prev) => ({
      ...prev,
      productName: quickForm.productName,
      requiredQuantity: quickForm.requiredQuantity,
      quantityUnit: quickForm.quantityUnit,
      locationName: quickForm.deliveryLocation,
      expectedPrice: quickForm.expectedPrice,
      priceUnit: quickForm.priceUnit,
    }));
    setIsRequestModalOpen(true);
  };

  // Submit Full Buyer Request
  const handleSubmitBuyerRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestFormData.productName.trim()) {
      alert(b.productNameRequired);
      return;
    }
    if (!requestFormData.requiredQuantity || Number(requestFormData.requiredQuantity) <= 0) {
      alert(b.pleaseProvideValidNumericRequired);
      return;
    }
    if (!requestFormData.locationName.trim() && !requestFormData.district.trim()) {
      alert(b.pleaseProvideDeliveryDestinationLocation);
      return;
    }

    const phoneToUse = requestFormData.phoneNumber || userPhone;
    if (!phoneToUse && !session?.userId) {
      alert(b.pleaseProvideContactPhoneNumber);
      return;
    }

    setSubmittingRequest(true);
    try {
      const payload = {
        productName: requestFormData.productName.trim(),
        variety: requestFormData.variety.trim() || undefined,
        requiredQuantity: Number(requestFormData.requiredQuantity),
        quantityUnit: requestFormData.quantityUnit,
        expectedPrice: requestFormData.expectedPrice ? Number(requestFormData.expectedPrice) : undefined,
        priceUnit: requestFormData.expectedPrice ? requestFormData.priceUnit : undefined,
        locationType: (requestFormData.latitude ? 'CURRENT' : 'MANUAL') as 'CURRENT' | 'MANUAL',
        locationName: requestFormData.locationName || undefined,
        village: requestFormData.village || undefined,
        district: requestFormData.district || undefined,
        state: requestFormData.state || undefined,
        pincode: requestFormData.pincode || undefined,
        latitude: requestFormData.latitude,
        longitude: requestFormData.longitude,
        photos: requestFormData.photos,
        phoneNumber: phoneToUse,
        buyerId: session?.userId,
      };

      const created = await AgriBazaarApi.createRequest(payload);
      if (phoneToUse && phoneToUse !== userPhone) {
        setUserPhone(phoneToUse);
        localStorage.setItem('bz_user_phone', phoneToUse);
      }

      setIsRequestModalOpen(false);
      setRequestConfirmedData(created);
      showToast(b.productRequestSubmittedKissanMithar);
      loadMyRequests();
    } catch (err: any) {
      console.error('Request submission failed:', err);
      alert(err.response?.data?.message || b.failedSubmitRequestPleaseCheck);
    } finally {
      setSubmittingRequest(false);
    }
  };

  // Submit Seller Listing Registration / Edit
  const handleSubmitSellerListing = async (e: React.FormEvent) => {
    e.preventDefault();
    const phoneToUse = sellerFormData.phoneNumber || userPhone;
    if (!phoneToUse && !session?.userId) {
      alert(b.pleaseProvideContactPhoneNumber2);
      return;
    }

    const minQ = sellerFormData.minQuantity ? Number(sellerFormData.minQuantity) : undefined;
    const maxQ = sellerFormData.maxQuantity ? Number(sellerFormData.maxQuantity) : undefined;

    if (minQ !== undefined && maxQ !== undefined && minQ > maxQ) {
      alert(b.minimumQuantityCannotGreaterThan);
      return;
    }

    setSubmittingSeller(true);
    try {
      const payload = {
        productName: sellerFormData.productName.trim() || undefined,
        variety: sellerFormData.variety.trim() || undefined,
        minQuantity: minQ,
        maxQuantity: maxQ,
        quantityUnit: minQ !== undefined || maxQ !== undefined ? sellerFormData.quantityUnit : undefined,
        price: sellerFormData.price ? Number(sellerFormData.price) : undefined,
        priceUnit: sellerFormData.price ? sellerFormData.priceUnit : undefined,
        locationType: (sellerFormData.latitude ? 'CURRENT' : 'MANUAL') as 'CURRENT' | 'MANUAL',
        locationName: sellerFormData.locationName || undefined,
        village: sellerFormData.village || undefined,
        district: sellerFormData.district || undefined,
        state: sellerFormData.state || undefined,
        pincode: sellerFormData.pincode || undefined,
        latitude: sellerFormData.latitude,
        longitude: sellerFormData.longitude,
        photos: sellerFormData.photos,
        notes: sellerFormData.notes || undefined,
        phoneNumber: phoneToUse,
        sellerId: session?.userId,
      };

      if (sellerFormData.id) {
        await AgriBazaarApi.updateListing(sellerFormData.id, payload);
        showToast(b.productListingUpdated);
      } else {
        await AgriBazaarApi.createListing(payload);
        showToast(b.productRegisteredKissanMitharAgri);
      }

      if (phoneToUse && phoneToUse !== userPhone) {
        setUserPhone(phoneToUse);
        localStorage.setItem('bz_user_phone', phoneToUse);
      }

      setIsSellerModalOpen(false);
      loadListings();
      loadMyProducts();
    } catch (err: any) {
      console.error('Seller submission failed:', err);
      alert(err.response?.data?.message || b.failedRegisterProduct);
    } finally {
      setSubmittingSeller(false);
    }
  };

  // Delete Seller Listing
  const handleDeleteListing = async (id: string) => {
    if (!window.confirm(b.sureWantRemoveProductListing)) return;
    try {
      await AgriBazaarApi.deleteListing(id);
      showToast(b.productListingRemoved);
      loadMyProducts();
      loadListings();
    } catch (err: any) {
      alert(err.response?.data?.message || b.failedRemoveListing);
    }
  };

  // Cancel Buyer Request
  const handleCancelRequest = async (id: string) => {
    if (!window.confirm(b.sureWantCancelRequest)) return;
    try {
      await AgriBazaarApi.cancelRequest(id);
      showToast(b.requestCancelled);
      loadMyRequests();
      if (selectedTrackingRequest?.id === id) {
        setSelectedTrackingRequest(null);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || b.cannotCancelRequestStage);
    }
  };

  // Phone Identification Modal
  const handleSavePhoneIdentity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!authPhoneInput.trim()) {
      alert(b.pleaseEnterPhoneNumber);
      return;
    }
    setUserPhone(authPhoneInput.trim());
    if (authNameInput.trim()) setUserName(authNameInput.trim());
    localStorage.setItem('bz_user_phone', authPhoneInput.trim());
    if (authNameInput.trim()) localStorage.setItem('bz_user_name', authNameInput.trim());
    setIsAuthModalOpen(false);
    showToast(fmt(b.identitySavedFor, { phone: authPhoneInput.trim() }));
  };

  // Status Badge Helper
  const renderStatusBadge = (status: string) => {
    const s = status.toUpperCase();
    let badgeClass = 'bz-badge-submitted';
    let label = status;

    switch (s) {
      case 'SUBMITTED':
        badgeClass = 'bz-badge-submitted';
        label = b.submitted;
        break;
      case 'UNDER_REVIEW':
        badgeClass = 'bz-badge-review';
        label = b.underReview;
        break;
      case 'SOURCING_IN_PROGRESS':
        badgeClass = 'bz-badge-sourcing';
        label = b.sourcing;
        break;
      case 'SUPPLIER_IDENTIFIED':
        badgeClass = 'bz-badge-identified';
        label = b.supplierFound;
        break;
      case 'VERIFICATION_IN_PROGRESS':
        badgeClass = 'bz-badge-verification';
        label = b.verifying;
        break;
      case 'PROCUREMENT_IN_PROGRESS':
        badgeClass = 'bz-badge-procurement';
        label = b.procuring;
        break;
      case 'DELIVERY_IN_PROGRESS':
        badgeClass = 'bz-badge-delivery';
        label = b.transit;
        break;
      case 'DELIVERED':
        badgeClass = 'bz-badge-delivered';
        label = b.delivered;
        break;
      case 'CANCELLED':
        badgeClass = 'bz-badge-cancelled';
        label = b.cancelled;
        break;
      case 'ACTIVE':
        badgeClass = 'bz-badge-sourcing';
        label = b.available;
        break;
      case 'FULFILLED':
        badgeClass = 'bz-badge-delivered';
        label = b.fulfilled;
        break;
    }

    return <span className={`bz-badge ${badgeClass}`}>{label}</span>;
  };

  // Available unique states for filtering
  const availableStates = useMemo(() => {
    const set = new Set<string>();
    listings.forEach((l) => {
      if (l.state) set.add(l.state);
    });
    return Array.from(set);
  }, [listings]);

  return (
    <div className="agri-bazaar-root">
      {/* Toast Feedback */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            backgroundColor: '#1b4332',
            color: '#ffffff',
            padding: '12px 20px',
            borderRadius: '9999px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
            zIndex: 9999,
            fontSize: '14px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <CheckCircle2 size={18} color="#52b788" />
          {toastMessage}
        </div>
      )}

      {/* ====================================================================
          1. HEADER AND NAVIGATION
          ==================================================================== */}
      <header className={`bz-header${compactHeader ? ' bz-header--compact' : ''}`}>
        <div className="bz-header-container" ref={headerRowRef}>
          {/* Brand Identity */}
          <a
            href="/"
            className="bz-brand"
            aria-label={b.kissanMitharHome}
            onClick={(e) => {
              // The logo always goes to the main Kissan Mithar landing page.
              e.preventDefault();
              onNavigateHome();
            }}
          >
            <img
              src="/kissan_mithar_logo_v2.png"
              alt={b.kissanMithar}
              className="bz-brand-logo"
            />
            <div className="bz-brand-text">
              <div className="bz-brand-title">
                Agri Bazaar <span className="bz-accent">{b.kissanMithar2}</span>
              </div>
              <div className="bz-brand-descriptor">
                {b.agriculturalProductsSourcingSupply}
              </div>
            </div>
          </a>

          {/* Desktop Navigation */}
          <nav className="bz-nav-desktop">
            <span
              className={`bz-nav-link ${currentView === 'home' ? 'active' : ''}`}
              onClick={() => setCurrentView('home')}
            >
              {b.navHome}
            </span>
            <span
              className={`bz-nav-link ${currentView === 'browse' ? 'active' : ''}`}
              onClick={() => setCurrentView('browse')}
            >
              {b.navBrowse}
            </span>
            <span
              className={`bz-nav-link ${currentView === 'how-it-works' ? 'active' : ''}`}
              onClick={() => setCurrentView('how-it-works')}
            >
              {b.navHowItWorks}
            </span>
            <span
              className={`bz-nav-link ${currentView === 'my-products' ? 'active' : ''}`}
              onClick={() => {
                if (!userPhone && !session) {
                  setIsAuthModalOpen(true);
                } else {
                  setCurrentView('my-products');
                }
              }}
            >
              {b.navSuppliers}
            </span>
            <span
              className={`bz-nav-link ${currentView === 'about' ? 'active' : ''}`}
              onClick={() => setCurrentView('about')}
            >
              {b.navAbout}
            </span>
            <span
              className={`bz-nav-link ${currentView === 'contact' ? 'active' : ''}`}
              onClick={() => setCurrentView('contact')}
            >
              {b.navContact}
            </span>
          </nav>

          {/* Header Action CTAs */}
          <div className="bz-header-actions">
            {/* User Activity Hub */}
            {userPhone || session ? (
              <div
                className="bz-user-menu-btn"
                onClick={() => {
                  if (currentView === 'my-requests') setCurrentView('my-products');
                  else setCurrentView('my-requests');
                }}
                title={b.switchBetweenBuyerRequestsSupplier}
              >
                <User size={15} />
                <span>{userName || userPhone || b.myAccount}</span>
                <ChevronDown size={14} />
              </div>
            ) : (
              <button
                className="bz-btn-pill bz-btn-ghost"
                onClick={() => setIsAuthModalOpen(true)}
              >
                <Phone size={14} />
                <span>{b.myOrders}</span>
              </button>
            )}

            {/* Admin Desk Direct Link if logged in as Admin/Expert */}
            {session && (session.role === 'ADMIN' || session.role === 'EXPERT') && (
              <button
                className="bz-btn-pill bz-btn-outline"
                onClick={onNavigateAdminDesk || onNavigateHome}
                title={b.goInternalSourcingDesk}
              >
                {b.adminDesk}
              </button>
            )}

            {/* Primary Request CTA */}
            <button
              className="bz-btn-pill bz-btn-primary"
              onClick={() => {
                setRequestFormData({
                  productName: '',
                  variety: '',
                  requiredQuantity: '',
                  quantityUnit: 'tonne',
                  expectedPrice: '',
                  priceUnit: '₹ / tonne',
                  locationName: '',
                  village: '',
                  district: '',
                  state: '',
                  pincode: '',
                  latitude: undefined,
                  longitude: undefined,
                  photos: [],
                  phoneNumber: userPhone,
                });
                setIsRequestModalOpen(true);
              }}
            >
              <Package size={15} />
              <span>{b.requestProduct}</span>
            </button>

            <LanguageSelect />

            {/* Mobile Menu Toggle */}
            <button
              className="bz-mobile-toggle"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={b.toggleNavigation}
            >
              {mobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="bz-mobile-drawer">
            <span
              className={`bz-mobile-nav-link ${currentView === 'home' ? 'active' : ''}`}
              onClick={() => {
                setCurrentView('home');
                setMobileMenuOpen(false);
              }}
            >
              {b.home}
            </span>
            <span
              className={`bz-mobile-nav-link ${currentView === 'browse' ? 'active' : ''}`}
              onClick={() => {
                setCurrentView('browse');
                setMobileMenuOpen(false);
              }}
            >
              {b.browseProducts}
            </span>
            <span
              className={`bz-mobile-nav-link ${currentView === 'how-it-works' ? 'active' : ''}`}
              onClick={() => {
                setCurrentView('how-it-works');
                setMobileMenuOpen(false);
              }}
            >
              {b.howWorks}
            </span>
            <span
              className={`bz-mobile-nav-link ${currentView === 'my-products' ? 'active' : ''}`}
              onClick={() => {
                setMobileMenuOpen(false);
                if (!userPhone && !session) setIsAuthModalOpen(true);
                else setCurrentView('my-products');
              }}
            >
              {b.forSuppliersMyProducts}
            </span>
            <span
              className={`bz-mobile-nav-link ${currentView === 'my-requests' ? 'active' : ''}`}
              onClick={() => {
                setMobileMenuOpen(false);
                if (!userPhone && !session) setIsAuthModalOpen(true);
                else setCurrentView('my-requests');
              }}
            >
              {b.myRequestsTracking}
            </span>
            <span
              className={`bz-mobile-nav-link ${currentView === 'about' ? 'active' : ''}`}
              onClick={() => {
                setCurrentView('about');
                setMobileMenuOpen(false);
              }}
            >
              {b.aboutAgriBazaar}
            </span>
            <span
              className={`bz-mobile-nav-link ${currentView === 'contact' ? 'active' : ''}`}
              onClick={() => {
                setCurrentView('contact');
                setMobileMenuOpen(false);
              }}
            >
              {b.contactHelp}
            </span>

            <div className="bz-mobile-actions">
              <button
                className="bz-btn-pill bz-btn-primary"
                style={{ width: '100%' }}
                onClick={() => {
                  setMobileMenuOpen(false);
                  setIsRequestModalOpen(true);
                }}
              >
                {b.requestProduct}
              </button>
              <button
                className="bz-btn-pill bz-btn-outline"
                style={{ width: '100%' }}
                onClick={() => {
                  setMobileMenuOpen(false);
                  setIsSellerModalOpen(true);
                }}
              >
                {b.registerSupplier}
              </button>
              {onAdminLogin && (
                <button
                  className="bz-btn-pill bz-btn-ghost"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onAdminLogin();
                  }}
                >
                  {b.adminLogin}
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* ====================================================================
          SUBVIEW DISPATCHER
          ==================================================================== */}
      {currentView === 'browse' ? (
        renderBrowseCatalogView()
      ) : currentView === 'my-requests' ? (
        renderMyRequestsView()
      ) : currentView === 'my-products' ? (
        renderMyProductsView()
      ) : currentView === 'how-it-works' ? (
        renderHowItWorksPageView()
      ) : currentView === 'about' ? (
        renderAboutPageView()
      ) : currentView === 'contact' ? (
        renderContactPageView()
      ) : (
        renderHomePageView()
      )}

      {/* ====================================================================
          FOOTER
          ==================================================================== */}
      <footer className="bz-footer">
        <div className="bz-footer-container">
          <div className="bz-footer-brand">
            <div className="bz-brand-title" style={{ color: '#ffffff' }}>
              Agri Bazaar <span style={{ color: '#52b788' }}>{b.kissanMithar2}</span>
            </div>
            <p style={{ color: '#94a3b8', fontSize: '14px', lineHeight: 1.6, maxWidth: 360 }}>
              {b.agriculturalNeedsSourcedDeliveredManaged}
            </p>
            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <span className="bz-badge bz-badge-sourcing">{b.managedSourcing}</span>
              <span className="bz-badge bz-badge-identified">{b.farmGateVerification}</span>
            </div>
          </div>

          <div>
            <div className="bz-footer-title">{b.navigation}</div>
            <div className="bz-footer-links">
              <span className="bz-footer-link" onClick={() => setCurrentView('home')}>
                {b.agriBazaarHome}
              </span>
              <span className="bz-footer-link" onClick={() => setCurrentView('browse')}>
                {b.browseProducts}
              </span>
              <span className="bz-footer-link" onClick={() => setCurrentView('how-it-works')}>
                {b.howWorks}
              </span>
              <span className="bz-footer-link" onClick={() => setCurrentView('about')}>
                {b.aboutService}
              </span>
              <span className="bz-footer-link" onClick={() => setCurrentView('contact')}>
                {b.contactSupport}
              </span>
            </div>
          </div>

          <div>
            <div className="bz-footer-title">{b.sourcingSupply}</div>
            <div className="bz-footer-links">
              <span className="bz-footer-link" onClick={() => setIsRequestModalOpen(true)}>
                {b.requestProduct}
              </span>
              <span className="bz-footer-link" onClick={() => setIsSellerModalOpen(true)}>
                {b.registerSupplier}
              </span>
              <span className="bz-footer-link" onClick={() => setCurrentView('my-requests')}>
                {b.myRequestsTracking}
              </span>
              <span className="bz-footer-link" onClick={() => setCurrentView('my-products')}>
                {b.myRegisteredProducts}
              </span>
              <span className="bz-footer-link" onClick={onNavigateHome}>
                {b.kissanMitharHome}
              </span>
            </div>
          </div>

          <div>
            <div className="bz-footer-title">{b.kissanMitharOperations}</div>
            <p style={{ color: '#94a3b8', fontSize: '13.5px', lineHeight: 1.6 }}>
              {b.centralOperationsDesk}
              <br />
              {b.telanganaAndhraPradeshAgriculturalSupply}
              <br />
              {b.supportHoursMonSat9}
            </p>
            <div style={{ marginTop: 12 }}>
              <span
                style={{ color: '#52b788', fontSize: '13px', cursor: 'pointer', fontWeight: 600 }}
                onClick={onAdminLogin}
              >
                {b.authorizedStaffAccess} →
              </span>
            </div>
          </div>
        </div>

        <div className="bz-footer-bottom">
          <div>{fmt(b.footerCopyright, { year: new Date().getFullYear() })}</div>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
            <a href="/privacy" style={{ color: 'inherit' }}>{b.privacyPolicy}</a>
            <a href="/terms" style={{ color: 'inherit' }}>{b.termsService}</a>
            <a href="/contact" style={{ color: 'inherit' }}>{m.siteFooter.contact}</a>
          </div>
        </div>
      </footer>

      {/* ====================================================================
          BUYER REQUEST MODAL
          ==================================================================== */}
      {isRequestModalOpen && (
        <div className="bz-modal-backdrop" onClick={() => setIsRequestModalOpen(false)}>
          <div className="bz-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="bz-modal-header">
              <div className="bz-modal-title">{b.requestAgriculturalProduct}</div>
              <button
                className="bz-modal-close-btn"
                onClick={() => setIsRequestModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmitBuyerRequest}>
              <div className="bz-modal-body">
                <div
                  style={{
                    background: '#f0fdf4',
                    border: '1px solid #bbf7d0',
                    borderRadius: '8px',
                    padding: '12px 16px',
                    fontSize: '13px',
                    color: '#166534',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <Info size={18} style={{ flexShrink: 0 }} />
                  <span>
                    <strong>{b.managedSourcing2}</strong> {b.managedSourcingNote}
                  </span>
                </div>

                {/* Product Name (Required) */}
                <div className="bz-form-group">
                  <label className="bz-form-label">
                    {b.labelProductName} <span className="req">*</span>
                  </label>
                  <input
                    type="text"
                    className="bz-input"
                    placeholder={b.eGLemonTomatoRed}
                    required
                    value={requestFormData.productName}
                    onChange={(e) =>
                      setRequestFormData({ ...requestFormData, productName: e.target.value })
                    }
                  />
                </div>

                {/* Variety (Optional) */}
                <div className="bz-form-group">
                  <label className="bz-form-label">
                    {b.varietyOptional}
                  </label>
                  <input
                    type="text"
                    className="bz-input"
                    placeholder={b.eGKagziBpt5204}
                    value={requestFormData.variety}
                    onChange={(e) =>
                      setRequestFormData({ ...requestFormData, variety: e.target.value })
                    }
                  />
                </div>

                {/* Required Quantity (Single Fixed Value, Required) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 14 }}>
                  <div className="bz-form-group">
                    <label className="bz-form-label">
                      {b.labelRequiredQuantityFixed} <span className="req">*</span>
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.1"
                      className="bz-input"
                      placeholder="e.g. 5"
                      required
                      value={requestFormData.requiredQuantity}
                      onChange={(e) =>
                        setRequestFormData({ ...requestFormData, requiredQuantity: e.target.value })
                      }
                    />
                  </div>

                  <div className="bz-form-group">
                    <label className="bz-form-label">
                      {b.labelQuantityUnit} <span className="req">*</span>
                    </label>
                    <select
                      className="bz-select"
                      value={requestFormData.quantityUnit}
                      onChange={(e) =>
                        setRequestFormData({ ...requestFormData, quantityUnit: e.target.value })
                      }
                    >
                      {QUANTITY_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {unitLabel(u)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Expected Price & Unit (Optional) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 14 }}>
                  <div className="bz-form-group">
                    <label className="bz-form-label">
                      {b.expectedPriceOptional}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="bz-input"
                      placeholder="e.g. 45000"
                      value={requestFormData.expectedPrice}
                      onChange={(e) =>
                        setRequestFormData({ ...requestFormData, expectedPrice: e.target.value })
                      }
                    />
                  </div>

                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.priceUnit}</label>
                    <select
                      className="bz-select"
                      value={requestFormData.priceUnit}
                      onChange={(e) =>
                        setRequestFormData({ ...requestFormData, priceUnit: e.target.value })
                      }
                    >
                      {PRICE_UNITS.map((p) => (
                        <option key={p} value={p}>
                          {unitLabel(p)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Delivery Location */}
                <div className="bz-form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="bz-form-label">
                      {b.labelDeliveryLocationDestination} <span className="req">*</span>
                    </label>
                    <button
                      type="button"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#2d6a4f',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                      onClick={() => handleDetectLocation('buyer')}
                    >
                      <Compass size={14} /> {b.useCurrentLocation}
                    </button>
                  </div>
                  <input
                    type="text"
                    className="bz-input"
                    placeholder={b.enterCityMandiVillageWarehouse}
                    required
                    value={requestFormData.locationName}
                    onChange={(e) =>
                      setRequestFormData({ ...requestFormData, locationName: e.target.value })
                    }
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.district}</label>
                    <input
                      type="text"
                      className="bz-input"
                      placeholder={b.eGRangareddy}
                      value={requestFormData.district}
                      onChange={(e) =>
                        setRequestFormData({ ...requestFormData, district: e.target.value })
                      }
                    />
                  </div>
                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.state}</label>
                    <input
                      type="text"
                      className="bz-input"
                      placeholder={b.eGTelangana}
                      value={requestFormData.state}
                      onChange={(e) =>
                        setRequestFormData({ ...requestFormData, state: e.target.value })
                      }
                    />
                  </div>
                </div>

                {/* Contact Phone Number */}
                <div className="bz-form-group">
                  <label className="bz-form-label">
                    {b.labelContactPhoneNumber} <span className="req">*</span>
                  </label>
                  <input
                    type="tel"
                    className="bz-input"
                    placeholder={b.n10DigitMobileNumber}
                    required
                    value={requestFormData.phoneNumber}
                    onChange={(e) =>
                      setRequestFormData({ ...requestFormData, phoneNumber: e.target.value })
                    }
                  />
                  <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                    {b.contactStrictlyKeptConfidentialKissan}
                  </span>
                </div>

                {/* Reference Photos */}
                <div className="bz-form-group">
                  <label className="bz-form-label">{b.referencePhotosOptional}</label>
                  <div className="bz-photo-upload-grid">
                    {requestFormData.photos.map((p, idx) => (
                      <div key={idx} className="bz-photo-preview-item">
                        <img src={p} alt={fmt(b.produceReferenceN, { n: idx + 1 })} />
                        <button
                          type="button"
                          className="bz-photo-remove-btn"
                          onClick={() => {
                            setRequestFormData({
                              ...requestFormData,
                              photos: requestFormData.photos.filter((_, i) => i !== idx),
                            });
                          }}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                    {requestFormData.photos.length < 4 && (
                      <label className="bz-upload-trigger-box">
                        <Upload size={18} />
                        <span>{b.addPhoto}</span>
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={(e) => handleUploadPhoto(e, 'buyer')}
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>

              <div className="bz-modal-footer">
                <button
                  type="button"
                  className="bz-btn-pill bz-btn-ghost"
                  onClick={() => setIsRequestModalOpen(false)}
                >
                  {b.cancel}
                </button>
                <button
                  type="submit"
                  className="bz-btn-pill bz-btn-primary"
                  disabled={submittingRequest}
                >
                  {submittingRequest ? b.submittingRequest : b.submitSourcingRequest}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          REQUEST CONFIRMATION MODAL
          ==================================================================== */}
      {requestConfirmedData && (
        <div className="bz-modal-backdrop" onClick={() => setRequestConfirmedData(null)}>
          <div className="bz-modal-box" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="bz-modal-header" style={{ borderBottom: 'none', paddingBottom: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    background: '#d8f3dc',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#2d6a4f',
                  }}
                >
                  <CheckCircle2 size={24} />
                </div>
                <div className="bz-modal-title">{b.requestReceived}</div>
              </div>
              <button className="bz-modal-close-btn" onClick={() => setRequestConfirmedData(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="bz-modal-body" style={{ paddingTop: 16 }}>
              <p style={{ fontSize: '15px', color: '#475569', lineHeight: 1.5 }}>
                {b.yourRequestFor}{' '}
                <strong style={{ color: '#1b4332' }}>
                  {fmt(b.qtyOfProduct, { qty: requestConfirmedData.requiredQuantity, unit: unitLabel(requestConfirmedData.quantityUnit), product: requestConfirmedData.productName })}
                </strong>{' '}
                {b.hasBeenSubmitted}
              </p>

              <div
                style={{
                  background: '#f8fafc',
                  padding: '16px',
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span style={{ color: '#64748b' }}>{b.requestId}</span>
                  <span style={{ fontWeight: 700, fontFamily: 'monospace' }}>
                    {requestConfirmedData.id.slice(0, 13)}...
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span style={{ color: '#64748b' }}>{b.status}</span>
                  {renderStatusBadge(requestConfirmedData.status)}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span style={{ color: '#64748b' }}>{b.deliveryLocation}</span>
                  <span style={{ fontWeight: 600 }}>{requestConfirmedData.locationName || b.specified}</span>
                </div>
              </div>

              <div style={{ fontSize: '13.5px', color: '#334155' }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>{b.nextSteps}</div>
                <ol style={{ paddingLeft: 20, margin: 0, lineHeight: 1.6 }}>
                  <li>{b.sourcingTeamMatchesSuitableGrowers}</li>
                  <li>{b.agronomistsVerifyAvailabilityQualityQuantity}</li>
                  <li>{b.coordinateFinalCommercialConfirmationDispatch}</li>
                </ol>
              </div>
            </div>

            <div className="bz-modal-footer">
              <button
                className="bz-btn-pill bz-btn-primary"
                style={{ width: '100%' }}
                onClick={() => {
                  setRequestConfirmedData(null);
                  setCurrentView('my-requests');
                }}
              >
                {b.trackRequestStatus}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          SELLER SUPPLIER REGISTRATION MODAL
          ==================================================================== */}
      {isSellerModalOpen && (
        <div className="bz-modal-backdrop" onClick={() => setIsSellerModalOpen(false)}>
          <div className="bz-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="bz-modal-header">
              <div className="bz-modal-title">
                {sellerFormData.id ? b.editSupplierProduct : b.registerAsAgriculturalSupplier}
              </div>
              <button className="bz-modal-close-btn" onClick={() => setIsSellerModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmitSellerListing}>
              <div className="bz-modal-body">
                <div
                  style={{
                    background: '#fbfaf6',
                    border: '1px solid #e9d8a6',
                    borderRadius: '8px',
                    padding: '12px 16px',
                    fontSize: '13px',
                    color: '#6b4c35',
                  }}
                >
                  {b.registerProduceHaveAvailableWhen}
                </div>

                {/* Product Name (Optional text) */}
                <div className="bz-form-group">
                  <label className="bz-form-label">{b.productName}</label>
                  <input
                    type="text"
                    className="bz-input"
                    placeholder={b.eGLemonTomatoPomegranate}
                    value={sellerFormData.productName}
                    onChange={(e) =>
                      setSellerFormData({ ...sellerFormData, productName: e.target.value })
                    }
                  />
                </div>

                {/* Variety (Optional text) */}
                <div className="bz-form-group">
                  <label className="bz-form-label">{b.varietyOptional}</label>
                  <input
                    type="text"
                    className="bz-input"
                    placeholder={b.eGBalajiBhagwaSona}
                    value={sellerFormData.variety}
                    onChange={(e) =>
                      setSellerFormData({ ...sellerFormData, variety: e.target.value })
                    }
                  />
                </div>

                {/* Min & Max Available Quantity Range */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.minAvailableQty}</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="bz-input"
                      placeholder="e.g. 500"
                      value={sellerFormData.minQuantity}
                      onChange={(e) =>
                        setSellerFormData({ ...sellerFormData, minQuantity: e.target.value })
                      }
                    />
                  </div>

                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.maxAvailableQty}</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="bz-input"
                      placeholder="e.g. 2000"
                      value={sellerFormData.maxQuantity}
                      onChange={(e) =>
                        setSellerFormData({ ...sellerFormData, maxQuantity: e.target.value })
                      }
                    />
                  </div>

                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.quantityUnit}</label>
                    <select
                      className="bz-select"
                      value={sellerFormData.quantityUnit}
                      onChange={(e) =>
                        setSellerFormData({ ...sellerFormData, quantityUnit: e.target.value })
                      }
                    >
                      {QUANTITY_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {unitLabel(u)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Price & Unit (Optional) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 14 }}>
                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.expectedPriceOptional}</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="bz-input"
                      placeholder="e.g. 35"
                      value={sellerFormData.price}
                      onChange={(e) =>
                        setSellerFormData({ ...sellerFormData, price: e.target.value })
                      }
                    />
                  </div>

                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.priceUnit}</label>
                    <select
                      className="bz-select"
                      value={sellerFormData.priceUnit}
                      onChange={(e) =>
                        setSellerFormData({ ...sellerFormData, priceUnit: e.target.value })
                      }
                    >
                      {PRICE_UNITS.map((p) => (
                        <option key={p} value={p}>
                          {unitLabel(p)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Location */}
                <div className="bz-form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="bz-form-label">{b.farmWarehouseLocation}</label>
                    <button
                      type="button"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#2d6a4f',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                      onClick={() => handleDetectLocation('seller')}
                    >
                      <Compass size={14} /> {b.detectCurrentLocation}
                    </button>
                  </div>
                  <input
                    type="text"
                    className="bz-input"
                    placeholder={b.enterVillageMandalDistrictAddress}
                    value={sellerFormData.locationName}
                    onChange={(e) =>
                      setSellerFormData({ ...sellerFormData, locationName: e.target.value })
                    }
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.district}</label>
                    <input
                      type="text"
                      className="bz-input"
                      placeholder={b.eGNalgonda}
                      value={sellerFormData.district}
                      onChange={(e) =>
                        setSellerFormData({ ...sellerFormData, district: e.target.value })
                      }
                    />
                  </div>
                  <div className="bz-form-group">
                    <label className="bz-form-label">{b.state}</label>
                    <input
                      type="text"
                      className="bz-input"
                      placeholder={b.eGTelangana}
                      value={sellerFormData.state}
                      onChange={(e) =>
                        setSellerFormData({ ...sellerFormData, state: e.target.value })
                      }
                    />
                  </div>
                </div>

                {/* Contact Phone */}
                <div className="bz-form-group">
                  <label className="bz-form-label">
                    {b.labelContactPhoneNumber} <span className="req">*</span>
                  </label>
                  <input
                    type="tel"
                    className="bz-input"
                    placeholder={b.n10DigitMobileNumber}
                    required
                    value={sellerFormData.phoneNumber}
                    onChange={(e) =>
                      setSellerFormData({ ...sellerFormData, phoneNumber: e.target.value })
                    }
                  />
                  <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                    {b.strictlyConfidentialOnlyKissanMithar}
                  </span>
                </div>

                {/* Product Photos */}
                <div className="bz-form-group">
                  <label className="bz-form-label">{b.productHarvestPhotos}</label>
                  <div className="bz-photo-upload-grid">
                    {sellerFormData.photos.map((p, idx) => (
                      <div key={idx} className="bz-photo-preview-item">
                        <img src={p} alt={fmt(b.productPhotoN, { n: idx + 1 })} />
                        <button
                          type="button"
                          className="bz-photo-remove-btn"
                          onClick={() => {
                            setSellerFormData({
                              ...sellerFormData,
                              photos: sellerFormData.photos.filter((_, i) => i !== idx),
                            });
                          }}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                    {sellerFormData.photos.length < 4 && (
                      <label className="bz-upload-trigger-box">
                        <Upload size={18} />
                        <span>{b.addPhoto}</span>
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={(e) => handleUploadPhoto(e, 'seller')}
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>

              <div className="bz-modal-footer">
                <button
                  type="button"
                  className="bz-btn-pill bz-btn-ghost"
                  onClick={() => setIsSellerModalOpen(false)}
                >
                  {b.cancel}
                </button>
                <button
                  type="submit"
                  className="bz-btn-pill bz-btn-primary"
                  disabled={submittingSeller}
                >
                  {submittingSeller ? b.saving : sellerFormData.id ? b.updateListing : b.registerProduce}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          PRODUCT DETAILS MODAL
          ==================================================================== */}
      {selectedListingDetail && (
        <div className="bz-modal-backdrop" onClick={() => setSelectedListingDetail(null)}>
          <div className="bz-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="bz-modal-header">
              <div className="bz-modal-title">
                {selectedListingDetail.productName || b.agriculturalProduce}
              </div>
              <button className="bz-modal-close-btn" onClick={() => setSelectedListingDetail(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="bz-modal-body">
              {/* Media gallery */}
              <div
                style={{
                  height: 260,
                  borderRadius: 14,
                  overflow: 'hidden',
                  background: '#f5f2eb',
                  position: 'relative',
                }}
              >
                <img
                  src={
                    selectedListingDetail.photos && selectedListingDetail.photos[0]
                      ? selectedListingDetail.photos[0]
                      : '/assets/services/crop-connect.png'
                  }
                  alt={selectedListingDetail.productName}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <span className="bz-product-badge">
                  {selectedListingDetail.status || b.available}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <h3 style={{ fontSize: '22px', fontWeight: 800, color: '#1b4332', margin: 0 }}>
                    {selectedListingDetail.productName || b.agriculturalProduce}
                  </h3>
                  {selectedListingDetail.variety && (
                    <div style={{ fontSize: '15px', color: '#b07d62', fontWeight: 600, marginTop: 4 }}>
                      Variety: {selectedListingDetail.variety}
                    </div>
                  )}
                </div>

                <div style={{ textAlign: 'right' }}>
                  {selectedListingDetail.price ? (
                    <div>
                      <div className="bz-price-val">
                        ₹ {selectedListingDetail.price.toLocaleString()}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        {selectedListingDetail.priceUnit || b.perUnit}
                      </div>
                    </div>
                  ) : (
                    <div className="bz-price-unspec">{b.priceConfirmedUponInquiry}</div>
                  )}
                </div>
              </div>

              {/* Specifications table */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 12,
                  background: '#f8fafc',
                  padding: 16,
                  borderRadius: 12,
                  border: '1px solid #e2e8f0',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>{b.availableVolume}</div>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#1e293b', marginTop: 2 }}>
                    {selectedListingDetail.minQuantity !== undefined || selectedListingDetail.maxQuantity !== undefined
                      ? `${selectedListingDetail.minQuantity || 0} - ${selectedListingDetail.maxQuantity || b.any} ${unitLabel(selectedListingDetail.quantityUnit)}`
                      : b.volumeToBeVerified}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>{b.sourcingLocation}</div>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#1e293b', marginTop: 2 }}>
                    {[selectedListingDetail.district, selectedListingDetail.state].filter(Boolean).join(', ') ||
                      selectedListingDetail.locationName ||
                      b.india}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>{b.supplierStatus}</div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#2d6a4f', marginTop: 2 }}>
                    {b.verifiedKissanMitharNetwork}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>{b.qualityVerification}</div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#2d6a4f', marginTop: 2 }}>
                    {b.siteFarmGateInspection}
                  </div>
                </div>
              </div>

              {/* Privacy Notice */}
              <div
                style={{
                  background: '#f0fdf4',
                  padding: '12px 16px',
                  borderRadius: 8,
                  border: '1px solid #bbf7d0',
                  fontSize: '12.5px',
                  color: '#166534',
                }}
              >
                <strong>{b.managedSourcingPolicy}</strong> {b.managedSourcingPolicyNote}
              </div>
            </div>

            <div className="bz-modal-footer">
              <button
                type="button"
                className="bz-btn-pill bz-btn-ghost"
                onClick={() => setSelectedListingDetail(null)}
              >
                {b.close}
              </button>
              <button
                type="button"
                className="bz-btn-pill bz-btn-primary"
                onClick={() => {
                  setRequestFormData((prev) => ({
                    ...prev,
                    productName: selectedListingDetail.productName || '',
                    variety: selectedListingDetail.variety || '',
                    quantityUnit: selectedListingDetail.quantityUnit || 'tonne',
                    expectedPrice: selectedListingDetail.price ? String(selectedListingDetail.price) : '',
                    priceUnit: selectedListingDetail.priceUnit || '₹ / tonne',
                  }));
                  setSelectedListingDetail(null);
                  setIsRequestModalOpen(true);
                }}
              >
                {b.requestKissanMitharSource}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          PHONE IDENTITY MODAL
          ==================================================================== */}
      {isAuthModalOpen && (
        <div className="bz-modal-backdrop" onClick={() => setIsAuthModalOpen(false)}>
          <div className="bz-modal-box" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="bz-modal-header">
              <div className="bz-modal-title">{b.trackOrdersListings}</div>
              <button className="bz-modal-close-btn" onClick={() => setIsAuthModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSavePhoneIdentity}>
              <div className="bz-modal-body">
                <p style={{ fontSize: '14px', color: '#64748b', margin: 0 }}>
                  {b.enterMobileNumberViewTrack}
                </p>

                <div className="bz-form-group">
                  <label className="bz-form-label">
                    {b.labelMobileNumber} <span className="req">*</span>
                  </label>
                  <input
                    type="tel"
                    className="bz-input"
                    placeholder={b.n10DigitMobileNumber}
                    required
                    value={authPhoneInput}
                    onChange={(e) => setAuthPhoneInput(e.target.value)}
                  />
                </div>

                <div className="bz-form-group">
                  <label className="bz-form-label">{b.nameOptional}</label>
                  <input
                    type="text"
                    className="bz-input"
                    placeholder={b.eGRameshKumar}
                    value={authNameInput}
                    onChange={(e) => setAuthNameInput(e.target.value)}
                  />
                </div>
              </div>

              <div className="bz-modal-footer">
                <button
                  type="button"
                  className="bz-btn-pill bz-btn-ghost"
                  onClick={() => setIsAuthModalOpen(false)}
                >
                  {b.cancel}
                </button>
                <button type="submit" className="bz-btn-pill bz-btn-primary">
                  {b.continue}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mobile App Bottom Navigation Bar */}
      <MobileBottomNav
        activeTab="bazaar"
        onNavigateHome={onNavigateHome}
        onNavigateBazaar={() => {
          setCurrentView('home');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onNavigateSection={(sectionId) => {
          if (sectionId === 'home') onNavigateHome();
          else if (sectionId === 'services') {
            window.location.href = '/#services';
          }
        }}
      />
    </div>
  );

  /* ========================================================================
     VIEW: HOMEPAGE
     ======================================================================== */
  function renderHomePageView() {
    return (
      <main>
        {/* 2.B HERO SECTION */}
        <section className="bz-hero-section">
          <div className="bz-hero-container">
            <div className="bz-hero-content">
              <div className="bz-pill-badge">
                <Sparkles size={14} />
                <span>{b.agriculturalProductsSourcingSupply}</span>
              </div>

              <h1 className="bz-hero-headline">
                {b.agriculturalNeedsSourcedDelivered}
              </h1>

              <p className="bz-hero-subtext">
                {b.fromFreshFruitsVegetablesPaddy}
              </p>

              <div className="bz-hero-ctas">
                <button
                  className="bz-btn-pill bz-btn-primary"
                  onClick={() => setIsRequestModalOpen(true)}
                >
                  <Package size={16} />
                  <span>{b.requestProduct}</span>
                </button>

                <button
                  className="bz-btn-pill bz-btn-outline"
                  onClick={() => setIsSellerModalOpen(true)}
                >
                  <ShoppingBag size={16} />
                  <span>{b.registerSupplier}</span>
                </button>
              </div>

              <div className="bz-trust-strip">
                <ShieldCheck size={18} />
                <span>{b.managedSourcingSupplierVerificationCoordinated}</span>
              </div>
            </div>

            <div className="bz-hero-visual">
              <div className="bz-hero-card-frame">
                <img
                  src="/assets/services/crop-connect.png"
                  alt={b.agriculturalSourcingSupply}
                  className="bz-hero-img-main"
                />
                <div className="bz-hero-badge-overlay">
                  <div>
                    <div className="bz-overlay-label">{b.managedSupplyDesk}</div>
                    <div className="bz-overlay-value">{b.farmGateQualityVerified}</div>
                  </div>
                  <span className="bz-badge bz-badge-sourcing">{b.n100Coordinated}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2.C QUICK PRODUCT REQUEST PANEL */}
        <section className="bz-quick-request-section">
          <div className="bz-quick-request-card">
            <div className="bz-quick-header">
              <div>
                <div className="bz-quick-title">
                  <Package size={20} color="#2d6a4f" />
                  <span>{b.quickProductSourcingRequest}</span>
                </div>
                <div className="bz-quick-subtitle">
                  {b.tellUsWhatNeedProcurement}
                </div>
              </div>
              <span className="bz-badge bz-badge-review">{b.noMiddlemanFees}</span>
            </div>

            <form onSubmit={handleContinueQuickRequest} className="bz-quick-form-grid">
              <div className="bz-form-group">
                <label className="bz-form-label">
                  {b.labelProductName} <span className="req">*</span>
                </label>
                <input
                  type="text"
                  className="bz-input"
                  placeholder={b.eGLemonPaddyMango}
                  required
                  value={quickForm.productName}
                  onChange={(e) => setQuickForm({ ...quickForm, productName: e.target.value })}
                />
              </div>

              <div className="bz-form-group">
                <label className="bz-form-label">
                  {b.labelRequiredQty} <span className="req">*</span>
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.1"
                  className="bz-input"
                  placeholder="e.g. 5"
                  required
                  value={quickForm.requiredQuantity}
                  onChange={(e) =>
                    setQuickForm({ ...quickForm, requiredQuantity: e.target.value })
                  }
                />
              </div>

              <div className="bz-form-group">
                <label className="bz-form-label">{b.unit}</label>
                <select
                  className="bz-select"
                  value={quickForm.quantityUnit}
                  onChange={(e) =>
                    setQuickForm({ ...quickForm, quantityUnit: e.target.value })
                  }
                >
                  {QUANTITY_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {unitLabel(u)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="bz-form-group bz-loc-group">
                <label className="bz-form-label">{b.deliveryLocation2}</label>
                <input
                  type="text"
                  className="bz-input"
                  placeholder={b.cityDistrict}
                  value={quickForm.deliveryLocation}
                  onChange={(e) =>
                    setQuickForm({ ...quickForm, deliveryLocation: e.target.value })
                  }
                />
                <button
                  type="button"
                  className="bz-loc-btn"
                  onClick={() => handleDetectLocation('quick')}
                  title={b.detectCurrentGpsLocation}
                >
                  <Compass size={16} />
                </button>
              </div>

              <div className="bz-form-group">
                <label className="bz-form-label">{b.expectedPrice}</label>
                <input
                  type="number"
                  step="any"
                  className="bz-input"
                  placeholder={b.optional}
                  value={quickForm.expectedPrice}
                  onChange={(e) =>
                    setQuickForm({ ...quickForm, expectedPrice: e.target.value })
                  }
                />
              </div>

              <div>
                <button
                  type="submit"
                  className="bz-btn-pill bz-btn-primary"
                  style={{ width: '100%', height: 46 }}
                >
                  <span>{b.continueRequest}</span>
                  <ArrowRight size={15} />
                </button>
              </div>
            </form>
          </div>
        </section>

        {/* 2.D BROWSE AGRICULTURAL PRODUCTS (FEATURED DISCOVERY) */}
        <section className="bz-section">
          <div className="bz-section-header">
            <div className="bz-section-title-wrap">
              <div className="bz-pill-badge">{b.registeredProduce}</div>
              <h2 className="bz-section-title">{b.browseAvailableAgriculturalProducts}</h2>
              <p className="bz-section-desc">
                {b.discoverActiveHarvestsNurseryStocks}
              </p>
            </div>

            <button
              className="bz-btn-pill bz-btn-outline"
              onClick={() => setCurrentView('browse')}
            >
              <span>{b.viewAllProducts}</span>
              <ChevronRight size={16} />
            </button>
          </div>

          {/* Product Cards Grid */}
          {loadingListings ? (
            <div style={{ textAlign: 'center', padding: '60px 0', color: '#64748b' }}>
              {b.loadingProductsFromVerifiedSuppliers}
            </div>
          ) : listings.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '60px 20px',
                background: '#ffffff',
                borderRadius: 16,
                border: '1px solid #e2e8f0',
              }}
            >
              <Package size={36} color="#64748b" style={{ margin: '0 auto 12px' }} />
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#1b4332' }}>
                {b.noProductListingsAvailableRight}
              </div>
              <p style={{ color: '#64748b', fontSize: '14px', maxWidth: 460, margin: '8px auto 20px' }}>
                {b.canStillSubmitCustomSourcing}
              </p>
              <button
                className="bz-btn-pill bz-btn-primary"
                onClick={() => setIsRequestModalOpen(true)}
              >
                {b.submitCustomSourcingRequest}
              </button>
            </div>
          ) : (
            <div className="bz-product-grid">
              {listings.slice(0, 8).map((listing) => (
                <div key={listing.id} className="bz-product-card">
                  <div className="bz-product-card-media">
                    <img
                      src={
                        listing.photos && listing.photos[0]
                          ? listing.photos[0]
                          : '/assets/services/crop-connect.png'
                      }
                      alt={listing.productName || b.agriculturalProduce}
                      className="bz-product-card-img"
                    />
                    <span className="bz-product-badge">
                      {listing.status || b.available}
                    </span>
                  </div>

                  <div className="bz-product-card-body">
                    <div className="bz-product-title-row">
                      <div className="bz-product-title">
                        {listing.productName || b.agriculturalProduce}
                      </div>
                    </div>

                    {listing.variety && (
                      <div className="bz-product-variety">{listing.variety}</div>
                    )}

                    <div className="bz-product-meta-item">
                      <Package size={15} />
                      <span>
                        {listing.minQuantity !== undefined || listing.maxQuantity !== undefined
                          ? `${listing.minQuantity || 0} - ${listing.maxQuantity || b.any} ${unitLabel(listing.quantityUnit)}`
                          : b.availabilityToBeConfirmed}
                      </span>
                    </div>

                    <div className="bz-product-meta-item">
                      <MapPin size={15} />
                      <span>
                        {[listing.district, listing.state].filter(Boolean).join(', ') ||
                          listing.locationName ||
                          b.verifiedSupplierLocation}
                      </span>
                    </div>

                    <div className="bz-product-price-row">
                      <div>
                        {listing.price ? (
                          <div className="bz-price-val">
                            ₹ {listing.price.toLocaleString()}{' '}
                            <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b' }}>
                              {listing.priceUnit}
                            </span>
                          </div>
                        ) : (
                          <div className="bz-price-unspec">{b.priceNotSpecified}</div>
                        )}
                      </div>

                      <button
                        className="bz-btn-pill bz-btn-outline"
                        style={{ padding: '6px 14px', fontSize: '13px' }}
                        onClick={() => setSelectedListingDetail(listing)}
                      >
                        {b.viewDetails}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 2.E HOW AGRI BAZAAR WORKS */}
        <section className="bz-section" style={{ background: '#fbfaf6', borderRadius: 24 }}>
          <div className="bz-section-header">
            <div className="bz-section-title-wrap">
              <div className="bz-pill-badge">{b.managedOperatingModel}</div>
              <h2 className="bz-section-title">{b.howAgriBazaarWorks}</h2>
              <p className="bz-section-desc">
                {b.handleCompleteSourcingLifecycleSo}
              </p>
            </div>
          </div>

          <div className="bz-how-it-works-grid">
            <div className="bz-step-card">
              <span className="bz-step-number">{b.step01}</span>
              <div className="bz-step-icon-wrap">
                <Package size={22} />
              </div>
              <div className="bz-step-heading">{b.tellUsWhatNeed}</div>
              <div className="bz-step-text">
                {b.buyersSubmitProductRequestRequired}
              </div>
            </div>

            <div className="bz-step-card">
              <span className="bz-step-number">{b.step02}</span>
              <div className="bz-step-icon-wrap">
                <Search size={22} />
              </div>
              <div className="bz-step-heading">{b.findSuitableSuppliers}</div>
              <div className="bz-step-text">
                {b.kissanMitharTeamSearchesRegistered}
              </div>
            </div>

            <div className="bz-step-card">
              <span className="bz-step-number">{b.step03}</span>
              <div className="bz-step-icon-wrap">
                <ShieldCheck size={22} />
              </div>
              <div className="bz-step-heading">{b.verifyDetails}</div>
              <div className="bz-step-text">
                {b.teamVerifiesAvailabilityQuantityQuality}
              </div>
            </div>

            <div className="bz-step-card">
              <span className="bz-step-number">{b.step04}</span>
              <div className="bz-step-icon-wrap">
                <Truck size={22} />
              </div>
              <div className="bz-step-heading">{b.coordinateSupply}</div>
              <div className="bz-step-text">
                {b.kissanMitharCoordinatesProcurementDelivery}
              </div>
            </div>
          </div>
        </section>

        {/* 2.F WHY CHOOSE AGRI BAZAAR? */}
        <section className="bz-section">
          <div className="bz-section-header">
            <div className="bz-section-title-wrap">
              <div className="bz-pill-badge">{b.serviceAdvantages}</div>
              <h2 className="bz-section-title">{b.whyChooseAgriBazaar}</h2>
              <p className="bz-section-desc">
                {b.unlikeOpenClassifiedsUnverifiedDirectories}
              </p>
            </div>
          </div>

          <div className="bz-why-grid">
            <div className="bz-why-card">
              <div className="bz-why-icon">
                <ShieldCheck size={22} />
              </div>
              <div className="bz-why-title">{b.managedSourcing}</div>
              <div className="bz-why-text">
                {b.directCoordinationThroughKissanMithar}
              </div>
            </div>

            <div className="bz-why-card">
              <div className="bz-why-icon">
                <Layers size={22} />
              </div>
              <div className="bz-why-title">{b.registeredSupplierNetwork}</div>
              <div className="bz-why-text">
                {b.directAccessAuthenticFarmersOrchard}
              </div>
            </div>

            <div className="bz-why-card">
              <div className="bz-why-icon">
                <Package size={22} />
              </div>
              <div className="bz-why-title">{b.bulkCustomVolume}</div>
              <div className="bz-why-text">
                {b.submitSpecificVolumeRequirementsFrom}
              </div>
            </div>

            <div className="bz-why-card">
              <div className="bz-why-icon">
                <Sparkles size={22} />
              </div>
              <div className="bz-why-title">{b.varietySpecMatching}</div>
              <div className="bz-why-text">
                {b.specifyExactCropVarietiesMaturity}
              </div>
            </div>

            <div className="bz-why-card">
              <div className="bz-why-icon">
                <MapPin size={22} />
              </div>
              <div className="bz-why-title">{b.locationAwareSourcing}</div>
              <div className="bz-why-text">
                {b.optimizedMatchingBasedGeographicalProximity}
              </div>
            </div>

            <div className="bz-why-card">
              <div className="bz-why-icon">
                <User size={22} />
              </div>
              <div className="bz-why-title">{b.humanCoordination}</div>
              <div className="bz-why-text">
                {b.agriculturalFieldCoordinatorsPhysicallyInspect}
              </div>
            </div>
          </div>
        </section>

        {/* 2.G BULK AND BUSINESS SOURCING */}
        <section className="bz-section" style={{ paddingTop: 0 }}>
          <div className="bz-bulk-box">
            <div>
              <div className="bz-pill-badge" style={{ background: 'rgba(255,255,255,0.15)', color: '#ffffff', borderColor: 'rgba(255,255,255,0.3)' }}>
                {b.commercialSourcing}
              </div>
              <h2 className="bz-bulk-title" style={{ marginTop: 14 }}>
                {b.needProductsInBulk}
              </h2>
              <p className="bz-bulk-text">
                {b.shareProductSpecificationsRequiredQuantity}
              </p>

              <div className="bz-bulk-audiences">
                <span className="bz-bulk-tag">{b.wholesalersTraders}</span>
                <span className="bz-bulk-tag">{b.retailChains}</span>
                <span className="bz-bulk-tag">{b.foodProcessors}</span>
                <span className="bz-bulk-tag">{b.hotelsCommercialKitchens}</span>
                <span className="bz-bulk-tag">{b.distributorsExporters}</span>
                <span className="bz-bulk-tag">{b.nurseryPlantations}</span>
              </div>
            </div>

            <div className="bz-bulk-action-wrap">
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#ffffff' }}>
                {b.dedicatedSourcingDesk}
              </div>
              <div style={{ fontSize: '13.5px', color: '#cbd5e1', lineHeight: 1.5 }}>
                {b.customQuotesStaggeredFulfillmentSchedules}
              </div>
              <button
                className="bz-btn-pill bz-btn-primary"
                style={{ background: '#52b788', color: '#0f2419', borderColor: '#52b788', width: '100%' }}
                onClick={() => setIsRequestModalOpen(true)}
              >
                <span>{b.submitBulkRequest}</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </section>

        {/* 2.H SUPPLIER REGISTRATION SECTION */}
        <section className="bz-section">
          <div className="bz-supplier-invite">
            <div>
              <div className="bz-pill-badge">{b.growerPartnership}</div>
              <h2 className="bz-section-title" style={{ marginTop: 12 }}>
                {b.supplyThroughAgriBazaar}
              </h2>
              <p className="bz-section-desc">
                {b.registerAgriculturalProductsGrowSupply}
              </p>

              <div className="bz-supplier-list">
                <div className="bz-supplier-item">
                  <CheckCircle2 size={18} />
                  <span>{b.registerCropsFruitsNurseryProduce}</span>
                </div>
                <div className="bz-supplier-item">
                  <CheckCircle2 size={18} />
                  <span>{b.maintainAvailableQuantityRange}</span>
                </div>
                <div className="bz-supplier-item">
                  <CheckCircle2 size={18} />
                  <span>{b.updatePricesLocationAnytime}</span>
                </div>
                <div className="bz-supplier-item">
                  <CheckCircle2 size={18} />
                  <span>{b.receiveSourcingEnquiriesThroughManaged}</span>
                </div>
              </div>

              <button
                className="bz-btn-pill bz-btn-primary"
                onClick={() => setIsSellerModalOpen(true)}
              >
                <ShoppingBag size={15} />
                <span>{b.registerSupplier}</span>
              </button>
            </div>

            <div style={{ borderRadius: 20, overflow: 'hidden', boxShadow: '0 12px 30px rgba(0,0,0,0.1)' }}>
              <img
                src="/assets/From Seed to Sale_ Farming Journey.png"
                alt={b.farmerHarvestSourcing}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            </div>
          </div>
        </section>

        {/* 2.I TRUST AND SERVICE PROCESS */}
        <section className="bz-section" style={{ background: '#ffffff', borderRadius: 24, border: '1px solid #e2e8f0' }}>
          <div className="bz-section-header">
            <div className="bz-section-title-wrap">
              <div className="bz-pill-badge">{b.trustQualityAssurance}</div>
              <h2 className="bz-section-title">{b.transparentVerificationFairTrade}</h2>
              <p className="bz-section-desc">
                {b.bridgeGapBetweenFarmGates}
              </p>
            </div>
          </div>

          <div className="bz-why-grid">
            <div className="bz-why-card" style={{ background: '#fbfaf6' }}>
              <div className="bz-why-title">{b.physicalFarmInspection}</div>
              <div className="bz-why-text">
                {b.beforeProcurementAgreementsFinalizedKissan}
              </div>
            </div>

            <div className="bz-why-card" style={{ background: '#fbfaf6' }}>
              <div className="bz-why-title">{b.certifiedWeighment}</div>
              <div className="bz-why-text">
                {b.weighingGradingConductedTransparentlyCertified}
              </div>
            </div>

            <div className="bz-why-card" style={{ background: '#fbfaf6' }}>
              <div className="bz-why-title">{b.strictPrivacyGuarantee}</div>
              <div className="bz-why-text">
                {b.growerBuyerPersonalContactNumbers}
              </div>
            </div>
          </div>
        </section>

        {/* 2.J FAQ SECTION */}
        <section className="bz-section">
          <div className="bz-section-header">
            <div className="bz-section-title-wrap">
              <div className="bz-pill-badge">{b.commonQuestions}</div>
              <h2 className="bz-section-title">{b.frequentlyAskedQuestions}</h2>
              <p className="bz-section-desc">
                {b.everythingNeedKnowAboutAgri}
              </p>
            </div>
          </div>

          <div className="bz-faq-grid">
            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.whatAgriBazaar}</span>
              </div>
              <div className="bz-faq-answer">
                {b.agriBazaarManagedAgriculturalProduct}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.howCanIRequestProduct}</span>
              </div>
              <div className="bz-faq-answer">
                {b.clickRequestProductEnterProduct}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.canIRequestProductsBulk}</span>
              </div>
              <div className="bz-faq-answer">
                {b.yesAgriBazaarSpecificallyOptimized}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.canIRequestProductNot}</span>
              </div>
              <div className="bz-faq-answer">
                {b.yesCanRequestAnyAgricultural}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.howCanIRegisterSupplier}</span>
              </div>
              <div className="bz-faq-answer">
                {b.clickRegisterSupplierProvideAvailable}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.canSellersUpdateProductQuantities}</span>
              </div>
              <div className="bz-faq-answer">
                {b.yesSellersCanViewEdit}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.howDoesKissanMitharCoordinate}</span>
              </div>
              <div className="bz-faq-answer">
                {b.centralDeskEvaluatesSupplierProximity}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.howCanITrackMy}</span>
              </div>
              <div className="bz-faq-answer">
                {b.canTrackRequestsUnderMy}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.productAvailabilityPricesGuaranteed}</span>
              </div>
              <div className="bz-faq-answer">
                {b.productAvailabilityConfirmedOnceAgronomists}
              </div>
            </div>

            <div className="bz-faq-item">
              <div className="bz-faq-question">
                <HelpCircle size={18} color="#2d6a4f" />
                <span>{b.howDoIContactKissan}</span>
              </div>
              <div className="bz-faq-answer">
                {b.canReachAgriBazaarCoordination}
              </div>
            </div>
          </div>
        </section>
      </main>
    );
  }

  /* ========================================================================
     VIEW: BROWSE CATALOG
     ======================================================================== */
  function renderBrowseCatalogView() {
    return (
      <main className="bz-section">
        <div className="bz-section-header">
          <div className="bz-section-title-wrap">
            <div className="bz-pill-badge">{b.agriculturalCatalog}</div>
            <h1 className="bz-section-title">{b.browseAvailableProducts}</h1>
            <p className="bz-section-desc">
              {b.searchRealAgriculturalProduceListings}
            </p>
          </div>

          <button
            className="bz-btn-pill bz-btn-primary"
            onClick={() => setIsRequestModalOpen(true)}
          >
            <Package size={15} />
            <span>{b.requestSpecificProduct}</span>
          </button>
        </div>

        {/* Search & Location Filter Bar */}
        <div className="bz-search-filters-bar">
          <div className="bz-search-input-wrap">
            <Search size={18} className="bz-search-icon" />
            <input
              type="text"
              className="bz-search-input"
              placeholder={b.searchProductNameVarietyLocation}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Filter size={16} color="#64748b" />
            <select
              className="bz-filter-select"
              value={selectedStateFilter}
              onChange={(e) => setSelectedStateFilter(e.target.value)}
            >
              <option value="">{b.allStatesRegions}</option>
              {availableStates.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Results */}
        {loadingListings ? (
          <div style={{ textAlign: 'center', padding: '80px 0', color: '#64748b' }}>
            {b.loadingAgriculturalProducts}
          </div>
        ) : listings.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '60px 20px',
              background: '#ffffff',
              borderRadius: 16,
              border: '1px solid #e2e8f0',
            }}
          >
            <Package size={40} color="#64748b" style={{ margin: '0 auto 12px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#1b4332' }}>
              {b.noProductsFoundMatchingSearch}
            </h3>
            <p style={{ color: '#64748b', fontSize: '14px', maxWidth: 440, margin: '8px auto 20px' }}>
              {b.donTWorrySubmitRequired}
            </p>
            <button
              className="bz-btn-pill bz-btn-primary"
              onClick={() => setIsRequestModalOpen(true)}
            >
              {b.requestKissanMitharSource}
            </button>
          </div>
        ) : (
          <div className="bz-product-grid">
            {listings.map((listing) => (
              <div key={listing.id} className="bz-product-card">
                <div className="bz-product-card-media">
                  <img
                    src={
                      listing.photos && listing.photos[0]
                        ? listing.photos[0]
                        : '/assets/services/crop-connect.png'
                    }
                    alt={listing.productName || b.agriculturalProduce}
                    className="bz-product-card-img"
                  />
                  <span className="bz-product-badge">
                    {listing.status || b.available}
                  </span>
                </div>

                <div className="bz-product-card-body">
                  <div className="bz-product-title-row">
                    <div className="bz-product-title">
                      {listing.productName || b.agriculturalProduce}
                    </div>
                  </div>

                  {listing.variety && (
                    <div className="bz-product-variety">{listing.variety}</div>
                  )}

                  <div className="bz-product-meta-item">
                    <Package size={15} />
                    <span>
                      {listing.minQuantity !== undefined || listing.maxQuantity !== undefined
                        ? `${listing.minQuantity || 0} - ${listing.maxQuantity || b.any} ${unitLabel(listing.quantityUnit)}`
                        : b.availabilityToBeConfirmed}
                    </span>
                  </div>

                  <div className="bz-product-meta-item">
                    <MapPin size={15} />
                    <span>
                      {[listing.district, listing.state].filter(Boolean).join(', ') ||
                        listing.locationName ||
                        b.verifiedSupplierLocation}
                    </span>
                  </div>

                  <div className="bz-product-price-row">
                    <div>
                      {listing.price ? (
                        <div className="bz-price-val">
                          ₹ {listing.price.toLocaleString()}{' '}
                          <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b' }}>
                            {listing.priceUnit}
                          </span>
                        </div>
                      ) : (
                        <div className="bz-price-unspec">{b.priceNotSpecified}</div>
                      )}
                    </div>

                    <button
                      className="bz-btn-pill bz-btn-outline"
                      style={{ padding: '6px 14px', fontSize: '13px' }}
                      onClick={() => setSelectedListingDetail(listing)}
                    >
                      {b.viewDetails}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    );
  }

  /* ========================================================================
     VIEW: BUYER MY REQUESTS & TRACKING
     ======================================================================== */
  function renderMyRequestsView() {
    return (
      <main className="bz-section">
        <div className="bz-section-header">
          <div className="bz-section-title-wrap">
            <div className="bz-pill-badge">{b.buyerOperations}</div>
            <h1 className="bz-section-title">{b.myProductRequestsTracking}</h1>
            <p className="bz-section-desc">
              {b.trackLive9StageStatus}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              className="bz-btn-pill bz-btn-outline"
              onClick={() => setIsAuthModalOpen(true)}
            >
              <Phone size={14} />
              <span>{userPhone ? fmt(b.phoneLabel, { phone: userPhone }) : b.enterPhoneNumber}</span>
            </button>
            <button
              className="bz-btn-pill bz-btn-primary"
              onClick={() => setIsRequestModalOpen(true)}
            >
              <Plus size={15} />
              <span>{b.newRequest}</span>
            </button>
          </div>
        </div>

        {/* Selected Request Tracking Detail Drawer */}
        {selectedTrackingRequest && (
          <div className="bz-tracking-container" style={{ marginBottom: 36 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h2 style={{ fontSize: '22px', fontWeight: 800, color: '#1b4332', margin: 0 }}>
                    {selectedTrackingRequest.productName}
                  </h2>
                  {renderStatusBadge(selectedTrackingRequest.status)}
                </div>
                <div style={{ fontSize: '13px', color: '#64748b', marginTop: 4 }}>
                  {b.requestIdLabel} <span style={{ fontFamily: 'monospace' }}>{selectedTrackingRequest.id}</span> • {b.submittedOn}{' '}
                  {new Date(selectedTrackingRequest.createdAt).toLocaleDateString()}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                {(selectedTrackingRequest.status === 'SUBMITTED' || selectedTrackingRequest.status === 'UNDER_REVIEW') && (
                  <button
                    className="bz-btn-pill bz-btn-ghost"
                    style={{ color: '#b91c1c', borderColor: '#fca5a5' }}
                    onClick={() => handleCancelRequest(selectedTrackingRequest.id)}
                  >
                    {b.cancelRequest}
                  </button>
                )}
                <button
                  className="bz-btn-pill bz-btn-ghost"
                  onClick={() => setSelectedTrackingRequest(null)}
                >
                  {b.closeTracking}
                </button>
              </div>
            </div>

            {/* Quick Metrics */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 14,
                margin: '20px 0',
                background: '#f8fafc',
                padding: 16,
                borderRadius: 12,
                border: '1px solid #e2e8f0',
              }}
            >
              <div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>{b.requiredQuantity}</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b' }}>
                  {selectedTrackingRequest.requiredQuantity} {unitLabel(selectedTrackingRequest.quantityUnit)}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>{b.deliveryDestination}</div>
                <div style={{ fontSize: '14.5px', fontWeight: 600, color: '#1e293b' }}>
                  {selectedTrackingRequest.locationName || b.specifiedDestination}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>{b.expectedBudget}</div>
                <div style={{ fontSize: '14.5px', fontWeight: 600, color: '#1e293b' }}>
                  {selectedTrackingRequest.expectedPrice
                    ? `₹ ${selectedTrackingRequest.expectedPrice.toLocaleString()} ${selectedTrackingRequest.priceUnit || ''}`
                    : b.openQuote}
                </div>
              </div>

              {selectedTrackingRequest.verifiedQuantity && (
                <div>
                  <div style={{ fontSize: '12px', color: '#15803d', fontWeight: 600 }}>{b.verifiedLotQuantity}</div>
                  <div style={{ fontSize: '16px', fontWeight: 700, color: '#15803d' }}>
                    {selectedTrackingRequest.verifiedQuantity} {unitLabel(selectedTrackingRequest.quantityUnit)}
                  </div>
                </div>
              )}
            </div>

            {/* 9-Stage Status Stepper */}
            <div style={{ marginTop: 24 }}>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#1b4332', marginBottom: 12 }}>
                {b.sourcingProgressFulfilmentTimeline}
              </div>

              {selectedTrackingRequest.status === 'CANCELLED' ? (
                <div
                  style={{
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    padding: 16,
                    borderRadius: 10,
                    color: '#991b1b',
                    fontSize: '14px',
                  }}
                >
                  {b.requestHasBeenCancelledIf}
                </div>
              ) : (
                <div className="bz-stepper-timeline">
                  {REQUEST_STATUS_STAGES.map((st, index) => {
                    const currentIndex = REQUEST_STATUS_STAGES.findIndex(
                      (s) => s.key === selectedTrackingRequest.status
                    );
                    const isCompleted = index < currentIndex;
                    const isActive = index === currentIndex;

                    return (
                      <div
                        key={st.key}
                        className={`bz-step-item ${isCompleted ? 'completed' : ''} ${isActive ? 'active' : ''}`}
                      >
                        <div className="bz-step-indicator">
                          {isCompleted ? <CheckCircle2 size={18} /> : index + 1}
                        </div>
                        <div className="bz-step-details">
                          <div className="bz-step-title">{index + 1}. {b.stages[st.key as keyof typeof b.stages].title}</div>
                          <div className="bz-step-desc">{b.stages[st.key as keyof typeof b.stages].desc}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* List of Requests */}
        {loadingMyRequests ? (
          <div style={{ textAlign: 'center', padding: '60px 0', color: '#64748b' }}>
            {b.loadingRequests}
          </div>
        ) : myRequests.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '60px 20px',
              background: '#ffffff',
              borderRadius: 16,
              border: '1px solid #e2e8f0',
            }}
          >
            <Package size={36} color="#64748b" style={{ margin: '0 auto 12px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#1b4332' }}>
              {b.noRequestsFoundPhoneNumber}
            </h3>
            <p style={{ color: '#64748b', fontSize: '14px', maxWidth: 440, margin: '8px auto 20px' }}>
              {userPhone
                ? fmt(b.noRequestsLinkedTo, { phone: userPhone })
                : b.enterPhoneToViewRequests}
            </p>
            <button
              className="bz-btn-pill bz-btn-primary"
              onClick={() => setIsRequestModalOpen(true)}
            >
              {b.requestProduct}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {myRequests.map((req) => (
              <div
                key={req.id}
                style={{
                  background: '#ffffff',
                  borderRadius: 14,
                  padding: '20px 24px',
                  border: '1px solid #e2e8f0',
                  boxShadow: 'var(--bz-shadow-sm)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 16,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#1b4332', margin: 0 }}>
                      {req.productName}
                    </h3>
                    {req.variety && (
                      <span style={{ fontSize: '13px', color: '#b07d62', fontWeight: 600 }}>
                        ({req.variety})
                      </span>
                    )}
                    {renderStatusBadge(req.status)}
                  </div>
                  <div style={{ fontSize: '13.5px', color: '#475569', marginTop: 6 }}>
                    {b.requiredLabel} <strong>{req.requiredQuantity} {unitLabel(req.quantityUnit)}</strong> • {b.destinationLabel}{' '}
                    <strong>{req.locationName || b.specified}</strong>
                  </div>
                  <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: 4 }}>
                    {fmt(b.submittedDateId, { date: new Date(req.createdAt).toLocaleDateString(), id: req.id.slice(0, 8) })}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    className="bz-btn-pill bz-btn-primary"
                    style={{ padding: '8px 18px', fontSize: '13.5px' }}
                    onClick={() => {
                      setSelectedTrackingRequest(req);
                      window.scrollTo({ top: 120, behavior: 'smooth' });
                    }}
                  >
                    {b.trackProgress}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    );
  }

  /* ========================================================================
     VIEW: SELLER MY PRODUCTS
     ======================================================================== */
  function renderMyProductsView() {
    return (
      <main className="bz-section">
        <div className="bz-section-header">
          <div className="bz-section-title-wrap">
            <div className="bz-pill-badge">{b.supplierDesk}</div>
            <h1 className="bz-section-title">{b.myRegisteredAgriculturalProduce}</h1>
            <p className="bz-section-desc">
              {b.manageHarvestCropsNurseryStocks}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              className="bz-btn-pill bz-btn-outline"
              onClick={() => setIsAuthModalOpen(true)}
            >
              <Phone size={14} />
              <span>{userPhone ? fmt(b.phoneLabel, { phone: userPhone }) : b.enterPhoneNumber}</span>
            </button>
            <button
              className="bz-btn-pill bz-btn-primary"
              onClick={() => {
                setSellerFormData({
                  id: undefined,
                  productName: '',
                  variety: '',
                  minQuantity: '',
                  maxQuantity: '',
                  quantityUnit: 'tonne',
                  price: '',
                  priceUnit: '₹ / tonne',
                  locationName: '',
                  village: '',
                  district: '',
                  state: '',
                  pincode: '',
                  latitude: undefined,
                  longitude: undefined,
                  photos: [],
                  phoneNumber: userPhone,
                  notes: '',
                });
                setIsSellerModalOpen(true);
              }}
            >
              <Plus size={15} />
              <span>{b.registerNewProduce}</span>
            </button>
          </div>
        </div>

        {/* List of Supplier Products */}
        {loadingMyProducts ? (
          <div style={{ textAlign: 'center', padding: '60px 0', color: '#64748b' }}>
            {b.loadingRegisteredProduce}
          </div>
        ) : myProducts.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '60px 20px',
              background: '#ffffff',
              borderRadius: 16,
              border: '1px solid #e2e8f0',
            }}
          >
            <ShoppingBag size={36} color="#64748b" style={{ margin: '0 auto 12px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#1b4332' }}>
              {b.havenTRegisteredAnyProducts}
            </h3>
            <p style={{ color: '#64748b', fontSize: '14px', maxWidth: 440, margin: '8px auto 20px' }}>
              {b.registerAvailableHarvestSoKissan}
            </p>
            <button
              className="bz-btn-pill bz-btn-primary"
              onClick={() => setIsSellerModalOpen(true)}
            >
              {b.registerSupplier}
            </button>
          </div>
        ) : (
          <div className="bz-product-grid">
            {myProducts.map((p) => (
              <div key={p.id} className="bz-product-card">
                <div className="bz-product-card-media">
                  <img
                    src={p.photos && p.photos[0] ? p.photos[0] : '/assets/services/crop-connect.png'}
                    alt={p.productName || b.produce}
                    className="bz-product-card-img"
                  />
                  <span className="bz-product-badge">{p.status || b.active}</span>
                </div>

                <div className="bz-product-card-body">
                  <div className="bz-product-title-row">
                    <div className="bz-product-title">{p.productName || b.agriculturalProduce}</div>
                  </div>

                  {p.variety && <div className="bz-product-variety">{p.variety}</div>}

                  <div className="bz-product-meta-item">
                    <Package size={15} />
                    <span>
                      {p.minQuantity !== undefined || p.maxQuantity !== undefined
                        ? `${p.minQuantity || 0} - ${p.maxQuantity || b.any} ${unitLabel(p.quantityUnit)}`
                        : b.quantityOnInquiry}
                    </span>
                  </div>

                  <div className="bz-product-meta-item">
                    <MapPin size={15} />
                    <span>
                      {[p.district, p.state].filter(Boolean).join(', ') || p.locationName || b.farmLocation}
                    </span>
                  </div>

                  <div className="bz-product-price-row">
                    <div>
                      {p.price ? (
                        <div className="bz-price-val">
                          ₹ {p.price.toLocaleString()}{' '}
                          <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b' }}>
                            {p.priceUnit}
                          </span>
                        </div>
                      ) : (
                        <div className="bz-price-unspec">{b.priceNotSpecified}</div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="bz-btn-pill bz-btn-outline"
                        style={{ padding: '6px 12px', fontSize: '12.5px' }}
                        onClick={() => {
                          setSellerFormData({
                            id: p.id,
                            productName: p.productName || '',
                            variety: p.variety || '',
                            minQuantity: p.minQuantity !== undefined ? String(p.minQuantity) : '',
                            maxQuantity: p.maxQuantity !== undefined ? String(p.maxQuantity) : '',
                            quantityUnit: p.quantityUnit || 'tonne',
                            price: p.price !== undefined ? String(p.price) : '',
                            priceUnit: p.priceUnit || '₹ / tonne',
                            locationName: p.locationName || '',
                            village: p.village || '',
                            district: p.district || '',
                            state: p.state || '',
                            pincode: p.pincode || '',
                            latitude: p.latitude,
                            longitude: p.longitude,
                            photos: p.photos || [],
                            phoneNumber: userPhone,
                            notes: p.notes || '',
                          });
                          setIsSellerModalOpen(true);
                        }}
                      >
                        <Edit2 size={13} />
                        <span>{b.edit}</span>
                      </button>

                      <button
                        className="bz-btn-pill bz-btn-ghost"
                        style={{ padding: '6px 10px', color: '#b91c1c' }}
                        onClick={() => handleDeleteListing(p.id)}
                        title={b.removeListing}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    );
  }

  /* ========================================================================
     VIEW: HOW IT WORKS DEDICATED PAGE
     ======================================================================== */
  function renderHowItWorksPageView() {
    return (
      <main className="bz-section">
        <div className="bz-section-header">
          <div className="bz-section-title-wrap">
            <div className="bz-pill-badge">{b.workflowArchitecture}</div>
            <h1 className="bz-section-title">{b.howAgriBazaarWorks}</h1>
            <p className="bz-section-desc">
              {b.understandManagedSourcingMethodologyDesigned}
            </p>
          </div>
        </div>

        <div className="bz-how-it-works-grid" style={{ marginBottom: 40 }}>
          <div className="bz-step-card">
            <span className="bz-step-number">01</span>
            <div className="bz-step-heading">{b.tellUsWhatNeed}</div>
            <div className="bz-step-text">
              {b.buyersSubmitProductRequestSpecifying}
            </div>
          </div>

          <div className="bz-step-card">
            <span className="bz-step-number">02</span>
            <div className="bz-step-heading">{b.findSuitableSuppliers}</div>
            <div className="bz-step-text">
              {b.kissanMitharInternalDeskSearches}
            </div>
          </div>

          <div className="bz-step-card">
            <span className="bz-step-number">03</span>
            <div className="bz-step-heading">{b.verifyDetails}</div>
            <div className="bz-step-text">
              {b.fieldAgronomistsInspectProduceDirectly}
            </div>
          </div>

          <div className="bz-step-card">
            <span className="bz-step-number">04</span>
            <div className="bz-step-heading">{b.coordinateSupply}</div>
            <div className="bz-step-text">
              {b.kissanMitharCoordinatesFairProcurement}
            </div>
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: 20,
            padding: 36,
            border: '1px solid #e2e8f0',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 32,
          }}
        >
          <div>
            <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#1b4332', marginTop: 0 }}>
              {b.problemOpenMarketplaces}
            </h3>
            <ul style={{ color: '#475569', lineHeight: 1.8, fontSize: '14.5px', paddingLeft: 20 }}>
              <li>{b.unverifiedListingsOftenLeadStock}</li>
              <li>{b.directPhoneNumbersAttractSpam}</li>
              <li>{b.absenceSiteInspectionLeadsGrade}</li>
              <li>{b.logisticsLoadingResponsibilitiesRemainUncoordinated}</li>
            </ul>
          </div>

          <div>
            <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#1b4332', marginTop: 0 }}>
              {b.agriBazaarAdvantage}
            </h3>
            <ul style={{ color: '#475569', lineHeight: 1.8, fontSize: '14.5px', paddingLeft: 20 }}>
              <li>{b.singlePointAccountabilityKissanMithar}</li>
              <li>{b.confidentialHandlingNoUnsolicitedPublic}</li>
              <li>{b.siteQualityCheckingQualifiedAgriculture}</li>
              <li>{b.endEndStatusTrackingFrom}</li>
            </ul>
          </div>
        </div>
      </main>
    );
  }

  /* ========================================================================
     VIEW: ABOUT AGRI BAZAAR
     ======================================================================== */
  function renderAboutPageView() {
    return (
      <main className="bz-section">
        <div className="bz-section-header">
          <div className="bz-section-title-wrap">
            <div className="bz-pill-badge">{b.aboutService2}</div>
            <h1 className="bz-section-title">{b.aboutAgriBazaarKissanMithar}</h1>
            <p className="bz-section-desc">
              {b.buildingDependableBridgeBetweenAgricultural}
            </p>
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: 20,
            padding: 40,
            border: '1px solid #e2e8f0',
            lineHeight: 1.7,
            color: '#334155',
            fontSize: '15.5px',
          }}
        >
          <p>
            <strong>{b.agriBazaar}</strong> {b.aboutAgriBazaarIntro}
          </p>

          <h3 style={{ color: '#1b4332', fontSize: '20px', fontWeight: 800, marginTop: 28 }}>
            {b.operatingPrinciples}
          </h3>
          <p>
            {b.agriculturalTradeCannotRelyAutomated}
          </p>

          <h3 style={{ color: '#1b4332', fontSize: '20px', fontWeight: 800, marginTop: 28 }}>
            {b.dataPrivacyGrowerProtection}
          </h3>
          <p>
            {b.strictlyProtectPersonalContactInformation}
          </p>

          <div style={{ marginTop: 32, display: 'flex', gap: 14 }}>
            <button className="bz-btn-pill bz-btn-primary" onClick={() => setIsRequestModalOpen(true)}>
              {b.requestProduct}
            </button>
            <button className="bz-btn-pill bz-btn-outline" onClick={() => setIsSellerModalOpen(true)}>
              {b.registerSupplier}
            </button>
          </div>
        </div>
      </main>
    );
  }

  /* ========================================================================
     VIEW: CONTACT & SUPPORT
     ======================================================================== */
  function renderContactPageView() {
    return (
      <main className="bz-section">
        <div className="bz-section-header">
          <div className="bz-section-title-wrap">
            <div className="bz-pill-badge">{b.supportCoordination}</div>
            <h1 className="bz-section-title">{b.contactAgriBazaarOperationsDesk}</h1>
            <p className="bz-section-desc">
              {b.contactDeskIntro}
            </p>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.2fr 0.8fr',
            gap: 32,
            background: '#ffffff',
            borderRadius: 20,
            padding: 36,
            border: '1px solid #e2e8f0',
          }}
        >
          <div>
            <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#1b4332', marginTop: 0 }}>
              {b.sourcingDeskEnquiries}
            </h3>
            <p style={{ color: '#475569', fontSize: '14.5px', lineHeight: 1.6 }}>
              {b.highVolumeProcurementCorporateInstitutional}
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                showToast(b.messageSentKissanMitharSourcing);
                (e.target as HTMLFormElement).reset();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 16 }}
            >
              <div className="bz-form-group">
                <label className="bz-form-label">{b.fullName}</label>
                <input type="text" className="bz-input" required placeholder={b.name} />
              </div>

              <div className="bz-form-group">
                <label className="bz-form-label">{b.phoneNumber}</label>
                <input type="tel" className="bz-input" required placeholder={b.n10DigitMobileNumber} />
              </div>

              <div className="bz-form-group">
                <label className="bz-form-label">{b.messageRequirementDetails}</label>
                <textarea
                  className="bz-input"
                  style={{ height: 100, padding: 12 }}
                  required
                  placeholder={b.describeProduceVolumeQuery}
                />
              </div>

              <button type="submit" className="bz-btn-pill bz-btn-primary" style={{ width: 'fit-content' }}>
                {b.sendMessage}
              </button>
            </form>
          </div>

          <div
            style={{
              background: '#fbfaf6',
              padding: 28,
              borderRadius: 14,
              border: '1px solid #e9d8a6',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <h4 style={{ fontSize: '16px', fontWeight: 800, color: '#1b4332', margin: 0 }}>
              {b.operatingDeskInformation}
            </h4>
            <div style={{ fontSize: '14px', color: '#475569', lineHeight: 1.6 }}>
              <strong>{b.kissanMitharOperations}</strong>
              <br />
              {b.centralTelanganaAndhraPradeshAgri}
              <br />
              {b.operatingHours}
            </div>

            <div style={{ fontSize: '14px', color: '#475569', lineHeight: 1.6 }}>
              <strong>{b.directActions}</strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                <span
                  style={{ color: '#2d6a4f', cursor: 'pointer', fontWeight: 600 }}
                  onClick={() => setIsRequestModalOpen(true)}
                >
                  → {b.submitProductRequest}
                </span>
                <span
                  style={{ color: '#2d6a4f', cursor: 'pointer', fontWeight: 600 }}
                  onClick={() => setIsSellerModalOpen(true)}
                >
                  → {b.registerSupplier}
                </span>
                <span
                  style={{ color: '#2d6a4f', cursor: 'pointer', fontWeight: 600 }}
                  onClick={() => setCurrentView('my-requests')}
                >
                  → {b.trackSourcingStatus}
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }
};

export default AgriBazaarPage;
