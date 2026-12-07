import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle2,
  Dumbbell,
  Info,
  Loader2,
  Lock,
  Save,
  Send,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { compressImageFile } from '../../lib/exportUtils';
import { isUserFullTimerOrLeader, listTeamMembers, withExponentialBackoff } from '../../lib/firestoreStore';
import {
  BtlRecceFormPayload,
  createBtlRecceFs,
  getReccePaymentDetailsFs,
  updateBtlRecceFs,
} from '../../lib/recceStore';
import { getTodayIsoLocal } from '../../lib/weekUtils';
import {
  BtlRecceItem,
  DbUser,
  RecceCategory,
  RecceCommercialStatus,
  RecceCommunityCategory,
  ReccePaymentDetails,
  RecceStallPlacement,
} from '../../types';
import { DriveMediaImg } from '../DriveMediaImg';
import { RecceLocationPicker, RecceLocationValue } from './RecceLocationPicker';

interface RecceFormViewProps {
  currentUser: DbUser;
  canAccessFinance: boolean;
  editingRecce?: BtlRecceItem | null;
  onSaved: (saved?: BtlRecceItem) => void;
  onCancel: () => void;
}

const CATEGORY_CARDS: {
  id: RecceCategory;
  title: string;
  subtitle: string;
  highlights: string;
  accentBg: string;
  accentBorder: string;
  accentText: string;
  icon: any;
}[] = [
  {
    id: 'Community',
    title: 'Gated Community',
    subtitle: 'Residential apartments, villas & societies',
    highlights: 'Tracks Total/Occupied/Vacant flats, Occupancy %, Towers, Canopy & Electricity',
    accentBg: 'bg-[#EFF6FF]',
    accentBorder: 'border-[#BFDBFE] hover:border-[#2563EB]',
    accentText: 'text-[#2563EB]',
    icon: Building2,
  },
  {
    id: 'Gym',
    title: 'Gym & Fitness Studio',
    subtitle: 'Fitness centers, clubs & wellness hubs',
    highlights: 'Tracks Daily Footfall, Membership Est., Indoor/Outdoor stall & Promo permission',
    accentBg: 'bg-[#F0FDF4]',
    accentBorder: 'border-[#BBF7D0] hover:border-[#16A34A]',
    accentText: 'text-[#16A34A]',
    icon: Dumbbell,
  },
  {
    id: 'Retail Store',
    title: 'Retail Store & Mart',
    subtitle: 'Supermarkets, kirana, organic & dairy outlets',
    highlights: 'Tracks Store Type, Footfall, Display/Sampling permissions & Commercial terms',
    accentBg: 'bg-[#FFF7ED]',
    accentBorder: 'border-[#FED7AA] hover:border-[#EA580C]',
    accentText: 'text-[#EA580C]',
    icon: Store,
  },
];

const RETAIL_STORE_TYPES = [
  'Supermarket / Hypermarket',
  'Organic & Health Store',
  'Dairy & Daily Needs',
  'Neighborhood Kirana',
  'Modern Trade Chain',
  'Other',
];

const PERMISSION_STATUSES = [
  'Pending Approval',
  'Verbal Consent Given',
  'Written Permission Obtained',
  'Under Committee Review',
  'Declined',
];

export const RecceFormView: React.FC<RecceFormViewProps> = ({
  currentUser,
  canAccessFinance,
  editingRecce = null,
  onSaved,
  onCancel,
}) => {
  const isEditing = Boolean(editingRecce);
  const fullTimer = isUserFullTimerOrLeader(currentUser);

  const [category, setCategory] = useState<RecceCategory | null>(editingRecce ? editingRecce.category : null);
  const [execRoster, setExecRoster] = useState<string[]>([]);

  // Location state
  const [locValue, setLocValue] = useState<RecceLocationValue>(() =>
    editingRecce
      ? {
          latitude: editingRecce.latitude,
          longitude: editingRecce.longitude,
          fullAddress: editingRecce.fullAddress,
          area: editingRecce.area,
          city: editingRecce.city,
          pinCode: editingRecce.pinCode || '',
          googlePlaceId: editingRecce.googlePlaceId || null,
          gpsAccuracyMeters: editingRecce.gpsAccuracyMeters ?? null,
          locationCapturedAt: editingRecce.locationCapturedAt || null,
          locationSource: editingRecce.locationSource,
        }
      : {
          latitude: null,
          longitude: null,
          fullAddress: '',
          area: '',
          city: currentUser.region || 'Hyderabad',
          pinCode: '',
          googlePlaceId: null,
          gpsAccuracyMeters: null,
          locationCapturedAt: null,
          locationSource: 'MANUAL_PIN',
        }
  );

  // Form fields
  const [form, setForm] = useState(() => ({
    locationName: editingRecce?.locationName || '',
    fmNumber: editingRecce?.fmNumber || '',
    branchName: editingRecce?.branchName || '',
    contactPersonName: editingRecce?.contactPersonName || '',
    contactNumber: editingRecce?.contactNumber || '',
    recceDate: editingRecce?.recceDate || getTodayIsoLocal(),
    assignedExecutiveName: editingRecce?.assignedExecutiveName || (fullTimer ? currentUser.name : ''),
    // Community
    totalFlats: editingRecce?.totalFlats ?? ('' as number | ''),
    occupiedFlats: editingRecce?.occupiedFlats ?? ('' as number | ''),
    estimatedPopulation: editingRecce?.estimatedPopulation ?? ('' as number | ''),
    towersCount: editingRecce?.towersCount ?? ('' as number | ''),
    communityCategory: (editingRecce?.communityCategory || 'High') as RecceCommunityCategory,
    existingMarketingActivities: editingRecce?.existingMarketingActivities || '',
    permissionStatus: editingRecce?.permissionStatus || 'Pending Approval',
    // Gym & Retail
    estimatedDailyFootfall: editingRecce?.estimatedDailyFootfall ?? ('' as number | ''),
    membershipEstimate: editingRecce?.membershipEstimate ?? ('' as number | ''),
    storeType: editingRecce?.storeType || RETAIL_STORE_TYPES[0],
    // Stall & Permissions
    stallSpaceAvailable: editingRecce ? editingRecce.stallSpaceAvailable : true,
    proposedStallLocation: editingRecce?.proposedStallLocation || '',
    stallSpaceAvailability: editingRecce?.stallSpaceAvailability || 'Available on Weekends (Fri–Sun)',
    stallLengthFt: editingRecce?.stallLengthFt || '10',
    stallWidthFt: editingRecce?.stallWidthFt || '10',
    stallDimensionsText: editingRecce?.stallDimensionsText || '',
    stallPlacement: (editingRecce?.stallPlacement || 'Outdoor') as RecceStallPlacement,
    brandingPermission: editingRecce ? editingRecce.brandingPermission : true,
    canopyPermission: editingRecce ? Boolean(editingRecce.canopyPermission) : true,
    promotionalActivityPermission: editingRecce ? Boolean(editingRecce.promotionalActivityPermission) : true,
    productDisplayPermission: editingRecce ? Boolean(editingRecce.productDisplayPermission) : true,
    samplingPermission: editingRecce ? Boolean(editingRecce.samplingPermission) : true,
    // Electricity & Facilities
    electricityAvailable: editingRecce ? editingRecce.electricityAvailable : true,
    electricityProvidedByCommunity: editingRecce ? Boolean(editingRecce.electricityProvidedByCommunity) : true,
    powerSocketNearStall: editingRecce ? Boolean(editingRecce.powerSocketNearStall) : true,
    additionalElectricityCharges: editingRecce?.additionalElectricityCharges || '',
    waterAvailability: editingRecce ? Boolean(editingRecce.waterAvailability) : false,
    rainProtection: editingRecce ? Boolean(editingRecce.rainProtection) : false,
    parkingAvailability: editingRecce ? Boolean(editingRecce.parkingAvailability) : true,
    otherFacilities: editingRecce?.otherFacilities || '',
    // Non-sensitive Commercial Summary
    commercialStatus: (editingRecce?.commercialStatus || 'Paid') as RecceCommercialStatus,
    stallRentalCharges: editingRecce?.stallRentalCharges ?? ('' as number | ''),
    securityDeposit: editingRecce?.securityDeposit ?? ('' as number | ''),
    paymentFrequency: editingRecce?.paymentFrequency || 'Per Event / Weekend',
    paymentMode: editingRecce?.paymentMode || 'Bank Transfer / NEFT',
    paymentTermsSummary: editingRecce?.paymentTermsSummary || '',
    remarks: editingRecce?.remarks || '',
  }));

  // Restricted Banking Subcollection Form (Section E Vault)
  const [bankForm, setBankForm] = useState<ReccePaymentDetails>({
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    ifscCode: '',
    upiId: '',
    gstDetails: '',
    paymentTerms: '',
    paymentDueDate: '',
  });
  const [loadingBank, setLoadingBank] = useState(false);

  // Photos state
  const [photoUrls, setPhotoUrls] = useState<string[]>(editingRecce?.photoUrls || []);
  const [photoDriveLinks, setPhotoDriveLinks] = useState<string[]>(editingRecce?.photoDriveLinks || []);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [photoStatusMsg, setPhotoStatusMsg] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listTeamMembers()
      .then((res) => {
        const names = res.users
          .filter((u) => u.isActive && (u.memberTier === 'Full-Timer' || u.roleName !== 'Team Member'))
          .map((u) => u.name);
        setExecRoster(Array.from(new Set(names)));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (isEditing && editingRecce?.hasRestrictedBankDetails && canAccessFinance) {
      setLoadingBank(true);
      getReccePaymentDetailsFs(editingRecce.id)
        .then((details) => {
          if (details) {
            setBankForm({
              accountHolderName: details.accountHolderName || '',
              bankName: details.bankName || '',
              accountNumber: details.accountNumber || '',
              ifscCode: details.ifscCode || '',
              upiId: details.upiId || '',
              gstDetails: details.gstDetails || '',
              paymentTerms: details.paymentTerms || '',
              paymentDueDate: details.paymentDueDate || '',
            });
          }
        })
        .catch(() => {})
        .finally(() => setLoadingBank(false));
    }
  }, [isEditing, editingRecce?.id, editingRecce?.hasRestrictedBankDetails, canAccessFinance]);

  // Community metrics auto-calculation
  const totalFlatsNum = form.totalFlats === '' ? null : Number(form.totalFlats);
  const occupiedFlatsNum = form.occupiedFlats === '' ? null : Number(form.occupiedFlats);
  const occupancyInvalid =
    category === 'Community' &&
    totalFlatsNum !== null &&
    occupiedFlatsNum !== null &&
    occupiedFlatsNum > totalFlatsNum;
  const vacantFlatsCalc =
    totalFlatsNum !== null && occupiedFlatsNum !== null && !occupancyInvalid
      ? Math.max(0, totalFlatsNum - occupiedFlatsNum)
      : null;
  const occupancyPctCalc =
    totalFlatsNum !== null && totalFlatsNum > 0 && occupiedFlatsNum !== null && !occupancyInvalid
      ? Number(((occupiedFlatsNum / totalFlatsNum) * 100).toFixed(1))
      : totalFlatsNum === 0 && occupiedFlatsNum === 0
      ? 0
      : null;

  const handlePhotoUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, Math.max(0, 15 - photoUrls.length));
    if (files.length === 0) {
      setError('Maximum 15 photos allowed per recce.');
      return;
    }

    setUploadingPhotos(true);
    setError(null);
    setPhotoStatusMsg('Compressing and uploading photos...');
    try {
      const compressed = await Promise.all(files.map((f) => compressImageFile(f, 1400, 0.8)));
      const fd = new FormData();
      compressed.forEach((f) => fd.append('files', f));
      fd.append('category', 'Recce Site Photo');
      fd.append('eventName', form.locationName || category || 'BTL Recce');
      fd.append('runAiAnalysis', 'false');
      fd.append('syncToDrive', 'false');

      const uploaded = await withExponentialBackoff(
        () =>
          apiFetch<{
            files: { fileUrl: string; driveWebViewLink?: string | null }[];
          }>('/api/media/upload', {
            method: 'POST',
            body: fd,
          }),
        {
          maxRetries: 3,
          initialDelayMs: 600,
          onRetry: (attempt) => setPhotoStatusMsg(`Retrying photo upload (${attempt}/3)...`),
        }
      );

      const newUrls = (uploaded.files || []).map((f) => f.fileUrl).filter(Boolean);
      const newLinks = (uploaded.files || [])
        .map((f) => f.driveWebViewLink || '')
        .filter(Boolean);
      setPhotoUrls((prev) => [...prev, ...newUrls].slice(0, 15));
      if (newLinks.length > 0) {
        setPhotoDriveLinks((prev) => [...prev, ...newLinks].slice(0, 15));
      }
      setPhotoStatusMsg(`${newUrls.length} photo(s) uploaded.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to upload recce photos.');
      setPhotoStatusMsg(null);
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleSubmit = async (submitAsDraft: boolean) => {
    if (!category) return;
    setError(null);

    if (!form.locationName.trim()) {
      setError(`Please enter the ${category} name.`);
      return;
    }
    if (!form.contactPersonName.trim()) {
      setError('Please enter the primary supervisor / manager name.');
      return;
    }
    if (!locValue.fullAddress.trim() || !locValue.area.trim() || !locValue.city.trim()) {
      setError('Please provide Full Address, Area, and City (capture via Google Maps or enter manually).');
      return;
    }
    if (locValue.latitude === null || locValue.longitude === null) {
      setError('Please capture GPS location or click on the Google Map to pin the exact site coordinates.');
      return;
    }
    if (occupancyInvalid) {
      setError('Occupied flats cannot exceed Total flats.');
      return;
    }
    if (category === 'Community' && (totalFlatsNum === null || occupiedFlatsNum === null)) {
      setError('Please enter both Total Flats and Occupied Flats for community assessment.');
      return;
    }

    const computedDimensions =
      form.stallDimensionsText.trim() ||
      (form.stallLengthFt.trim() && form.stallWidthFt.trim()
        ? `${form.stallLengthFt.trim()} ft × ${form.stallWidthFt.trim()} ft`
        : '');

    const payload: BtlRecceFormPayload = {
      category,
      locationName: form.locationName.trim(),
      fmNumber: form.fmNumber.trim() || null,
      branchName: form.branchName.trim() || null,
      contactPersonName: form.contactPersonName.trim(),
      contactNumber: form.contactNumber.trim() || null,
      fullAddress: locValue.fullAddress.trim(),
      area: locValue.area.trim(),
      city: locValue.city.trim(),
      pinCode: locValue.pinCode.trim() || null,
      latitude: locValue.latitude,
      longitude: locValue.longitude,
      googlePlaceId: locValue.googlePlaceId,
      gpsAccuracyMeters: locValue.gpsAccuracyMeters,
      locationCapturedAt: locValue.locationCapturedAt || new Date().toISOString(),
      locationSource: locValue.locationSource,
      recceDate: form.recceDate || getTodayIsoLocal(),
      assignedExecutiveName: form.assignedExecutiveName.trim() || null,
      recceStatus: submitAsDraft ? 'Draft' : 'Submitted',
      // Community
      totalFlats: category === 'Community' ? totalFlatsNum : null,
      occupiedFlats: category === 'Community' ? occupiedFlatsNum : null,
      estimatedPopulation:
        category === 'Community' && form.estimatedPopulation !== ''
          ? Number(form.estimatedPopulation)
          : null,
      towersCount:
        category === 'Community' && form.towersCount !== '' ? Number(form.towersCount) : null,
      communityCategory: category === 'Community' ? form.communityCategory : null,
      existingMarketingActivities:
        category === 'Community' ? form.existingMarketingActivities.trim() || null : null,
      permissionStatus: form.permissionStatus || null,
      // Gym / Retail
      estimatedDailyFootfall:
        category !== 'Community' && form.estimatedDailyFootfall !== ''
          ? Number(form.estimatedDailyFootfall)
          : null,
      membershipEstimate:
        category === 'Gym' && form.membershipEstimate !== ''
          ? Number(form.membershipEstimate)
          : null,
      storeType: category === 'Retail Store' ? form.storeType || null : null,
      // Stall & Permissions
      stallSpaceAvailable: form.stallSpaceAvailable,
      proposedStallLocation: form.proposedStallLocation.trim() || null,
      stallSpaceAvailability: form.stallSpaceAvailability.trim() || null,
      stallLengthFt: form.stallLengthFt.trim() || null,
      stallWidthFt: form.stallWidthFt.trim() || null,
      stallDimensionsText: computedDimensions || null,
      stallPlacement: form.stallPlacement,
      brandingPermission: form.brandingPermission,
      canopyPermission: form.canopyPermission,
      promotionalActivityPermission: form.promotionalActivityPermission,
      productDisplayPermission: form.productDisplayPermission,
      samplingPermission: form.samplingPermission,
      // Facilities
      electricityAvailable: form.electricityAvailable,
      electricityProvidedByCommunity: form.electricityProvidedByCommunity,
      powerSocketNearStall: form.powerSocketNearStall,
      additionalElectricityCharges: form.additionalElectricityCharges.trim() || null,
      waterAvailability: form.waterAvailability,
      rainProtection: form.rainProtection,
      parkingAvailability: form.parkingAvailability,
      otherFacilities: form.otherFacilities.trim() || null,
      // Commercial Summary
      commercialStatus: form.commercialStatus,
      stallRentalCharges: form.stallRentalCharges === '' ? null : Number(form.stallRentalCharges),
      securityDeposit: form.securityDeposit === '' ? null : Number(form.securityDeposit),
      paymentFrequency: form.paymentFrequency.trim() || null,
      paymentMode: form.paymentMode.trim() || null,
      paymentTermsSummary: form.paymentTermsSummary.trim() || null,
      photoUrls,
      photoDriveLinks,
      remarks: form.remarks.trim() || null,
    };

    setSubmitting(true);
    try {
      if (isEditing && editingRecce) {
        await updateBtlRecceFs(currentUser, editingRecce, payload, bankForm, canAccessFinance);
        onSaved();
      } else {
        const created = await createBtlRecceFs(currentUser, payload, bankForm);
        onSaved(created);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to save recce record.');
    } finally {
      setSubmitting(false);
    }
  };

  // Step 1: Category Selector when adding new recce
  if (!category) {
    return (
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#111C14]">
              Select Location Category for New BTL Recce
            </h3>
            <p className="text-xs text-[#526658] mt-1">
              Choose the venue category to load tailored site audit, occupancy/footfall, stall & commercial fields.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E2EAE3] rounded-lg text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {CATEGORY_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setCategory(card.id)}
                className={`text-left p-5 rounded-xl border-2 transition-all cursor-pointer flex flex-col gap-3 ${card.accentBg} ${card.accentBorder}`}
              >
                <div className="flex items-center justify-between">
                  <span className={`p-2.5 rounded-lg bg-white border border-black/5 ${card.accentText}`}>
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className={`text-[11px] font-semibold ${card.accentText}`}>Select →</span>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[#111C14]">{card.title}</h4>
                  <p className="text-xs text-[#526658] mt-0.5">{card.subtitle}</p>
                </div>
                <p className="text-[11px] text-[#526658] leading-relaxed border-t border-black/10 pt-2.5">
                  {card.highlights}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const nameLabel =
    category === 'Community'
      ? 'Community Name *'
      : category === 'Gym'
      ? 'Gym Name *'
      : 'Retail Store Name *';
  const contactLabel =
    category === 'Community'
      ? 'Supervisor Name *'
      : category === 'Gym'
      ? 'Manager Name *'
      : 'Store Manager Name *';

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {!isEditing && (
            <button
              type="button"
              onClick={() => setCategory(null)}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2EAE3] text-xs font-medium text-[#526658] hover:bg-[#F3F7F4] cursor-pointer"
            >
              Change Category
            </button>
          )}
          <div>
            <h3 className="text-base font-semibold text-[#111C14]">
              {isEditing ? `Edit ${category} Recce (${editingRecce?.recceCode})` : `New ${category} BTL Recce`}
            </h3>
            <p className="text-xs text-[#526658]">
              {fullTimer
                ? `Conducted by ${currentUser.name} · Auto-captures live coordinates and separates sensitive payment records.`
                : `Data Collector: ${currentUser.name} (Intern) · Capture site details, live GPS coordinates, and proposed stall photos.`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg border border-[#E2EAE3] text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer"
        >
          Cancel
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* SECTION A: Basic & Location Information */}
      <section className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="border-b border-[#E2EAE3] pb-2.5">
          <h4 className="text-sm font-semibold text-[#111C14]">
            Section A — Basic Details & Google Maps Location
          </h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block font-medium text-[#526658] mb-1">{nameLabel}</label>
            <input
              type="text"
              value={form.locationName}
              onChange={(e) => setForm({ ...form, locationName: e.target.value })}
              placeholder={
                category === 'Community'
                  ? 'e.g. My Home Bhooja'
                  : category === 'Gym'
                  ? 'e.g. Cult.fit Jubilee Hills'
                  : 'e.g. Ratnadeep Supermarket'
              }
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>

          {category === 'Community' ? (
            <div>
              <label className="block font-medium text-[#526658] mb-1">FM Number (Optional)</label>
              <input
                type="text"
                value={form.fmNumber}
                onChange={(e) => setForm({ ...form, fmNumber: e.target.value })}
                placeholder="e.g. FM-204"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
              />
            </div>
          ) : (
            <div>
              <label className="block font-medium text-[#526658] mb-1">
                {category === 'Gym' ? 'Branch Name' : 'Store Branch'}
              </label>
              <input
                type="text"
                value={form.branchName}
                onChange={(e) => setForm({ ...form, branchName: e.target.value })}
                placeholder="e.g. Kondapur Main Road"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
              />
            </div>
          )}

          <div>
            <label className="block font-medium text-[#526658] mb-1">Recce Date *</label>
            <input
              type="date"
              value={form.recceDate}
              onChange={(e) => setForm({ ...form, recceDate: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>

          <div>
            <label className="block font-medium text-[#526658] mb-1">{contactLabel}</label>
            <input
              type="text"
              value={form.contactPersonName}
              onChange={(e) => setForm({ ...form, contactPersonName: e.target.value })}
              placeholder="Primary POC full name"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>

          <div>
            <label className="block font-medium text-[#526658] mb-1">Contact Number</label>
            <input
              type="tel"
              value={form.contactNumber}
              onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
              placeholder="+91 98XXXXXXXX"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>

          <div>
            <label className="block font-medium text-[#526658] mb-1">
              Assigned Marketing Executive
            </label>
            <input
              type="text"
              list="recce-exec-options"
              value={form.assignedExecutiveName}
              onChange={(e) => setForm({ ...form, assignedExecutiveName: e.target.value })}
              placeholder="Select or enter Marketing Executive"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
            <datalist id="recce-exec-options">
              {execRoster.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Google Maps GPS / Place / Manual Pin Picker */}
        <RecceLocationPicker value={locValue} category={category} onChange={setLocValue} />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-medium text-[#526658] mb-1">Full Address *</label>
            <input
              type="text"
              value={locValue.fullAddress}
              onChange={(e) => setLocValue({ ...locValue, fullAddress: e.target.value })}
              placeholder="Street, building, landmark"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>
          <div>
            <label className="block font-medium text-[#526658] mb-1">Area / Locality *</label>
            <input
              type="text"
              value={locValue.area}
              onChange={(e) => setLocValue({ ...locValue, area: e.target.value })}
              placeholder="e.g. Gachibowli"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-medium text-[#526658] mb-1">City *</label>
              <input
                type="text"
                value={locValue.city}
                onChange={(e) => setLocValue({ ...locValue, city: e.target.value })}
                placeholder="Hyderabad"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#526658] mb-1">PIN Code</label>
              <input
                type="text"
                value={locValue.pinCode}
                onChange={(e) => setLocValue({ ...locValue, pinCode: e.target.value })}
                placeholder="500032"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono focus:outline-none focus:border-[#166534]"
              />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION B: Category Scale, Occupancy & Audience */}
      <section className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="border-b border-[#E2EAE3] pb-2.5">
          <h4 className="text-sm font-semibold text-[#111C14]">
            Section B — {category === 'Community' ? 'Occupancy & Community Scale' : 'Footfall & Venue Profile'}
          </h4>
        </div>

        {category === 'Community' ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block font-medium text-[#526658] mb-1">Total Flats *</label>
                <input
                  type="number"
                  min={0}
                  value={form.totalFlats}
                  onChange={(e) =>
                    setForm({ ...form, totalFlats: e.target.value === '' ? '' : Number(e.target.value) })
                  }
                  placeholder="e.g. 650"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono focus:outline-none focus:border-[#166534]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#526658] mb-1">Occupied Flats *</label>
                <input
                  type="number"
                  min={0}
                  value={form.occupiedFlats}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      occupiedFlats: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  placeholder="e.g. 520"
                  className={`w-full px-3 py-2 border rounded-lg font-mono focus:outline-none ${
                    occupancyInvalid
                      ? 'border-[#DC2626] bg-[#FEF2F2]'
                      : 'border-[#E2EAE3] focus:border-[#166534]'
                  }`}
                />
              </div>
              <div className="bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg px-3 py-2">
                <div className="text-[11px] text-[#526658]">Vacant Flats (Auto)</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#111C14] mt-0.5">
                  {vacantFlatsCalc !== null ? vacantFlatsCalc.toLocaleString('en-IN') : '—'}
                </div>
              </div>
              <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3 py-2">
                <div className="text-[11px] text-[#166534]">Occupancy % (Auto)</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#166534] mt-0.5">
                  {occupancyPctCalc !== null ? `${occupancyPctCalc}%` : '—'}
                </div>
              </div>
            </div>

            {occupancyInvalid && (
              <div className="text-[11px] text-[#DC2626] font-medium">
                Occupied flats ({occupiedFlatsNum}) cannot exceed Total flats ({totalFlatsNum}).
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block font-medium text-[#526658] mb-1">
                  Est. Resident Population
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.estimatedPopulation}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      estimatedPopulation: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  placeholder="Optional"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-[#526658] mb-1">
                  Number of Towers / Blocks
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.towersCount}
                  onChange={(e) =>
                    setForm({ ...form, towersCount: e.target.value === '' ? '' : Number(e.target.value) })
                  }
                  placeholder="Optional"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-[#526658] mb-1">Community Category</label>
                <select
                  value={form.communityCategory}
                  onChange={(e) =>
                    setForm({ ...form, communityCategory: e.target.value as RecceCommunityCategory })
                  }
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="Premium">Premium</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Standard">Standard</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#526658] mb-1">Permission Status</label>
                <select
                  value={form.permissionStatus}
                  onChange={(e) => setForm({ ...form, permissionStatus: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  {PERMISSION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#526658] mb-1">
                Existing Marketing / Promotional Activities
              </label>
              <input
                type="text"
                value={form.existingMarketingActivities}
                onChange={(e) => setForm({ ...form, existingMarketingActivities: e.target.value })}
                placeholder="e.g. Competitors seen, MyGate noticeboards, weekend stalls permitted"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#526658] mb-1">
                Estimated Daily Footfall
              </label>
              <input
                type="number"
                min={0}
                value={form.estimatedDailyFootfall}
                onChange={(e) =>
                  setForm({
                    ...form,
                    estimatedDailyFootfall: e.target.value === '' ? '' : Number(e.target.value),
                  })
                }
                placeholder="e.g. 250"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
              />
            </div>

            {category === 'Gym' ? (
              <div>
                <label className="block font-medium text-[#526658] mb-1">
                  Membership Estimate (Optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.membershipEstimate}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      membershipEstimate: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  placeholder="e.g. 600"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                />
              </div>
            ) : (
              <div>
                <label className="block font-medium text-[#526658] mb-1">Store Type</label>
                <select
                  value={form.storeType}
                  onChange={(e) => setForm({ ...form, storeType: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  {RETAIL_STORE_TYPES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-medium text-[#526658] mb-1">Permission Status</label>
              <select
                value={form.permissionStatus}
                onChange={(e) => setForm({ ...form, permissionStatus: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                {PERMISSION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </section>

      {/* SECTION C: Stall Space, Permissions & Photos */}
      <section className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="border-b border-[#E2EAE3] pb-2.5">
          <h4 className="text-sm font-semibold text-[#111C14]">
            Section C — Stall Space, Permissions & Site Photos
          </h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <label className="block font-medium text-[#526658] mb-1">
              {category === 'Community' ? 'Stall Space Available?' : 'Promotional Space Available?'}
            </label>
            <select
              value={form.stallSpaceAvailable ? 'yes' : 'no'}
              onChange={(e) => setForm({ ...form, stallSpaceAvailable: e.target.value === 'yes' })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="yes">Yes — Available</option>
              <option value="no">No — Unavailable</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#526658] mb-1">Proposed Stall Location</label>
            <input
              type="text"
              value={form.proposedStallLocation}
              onChange={(e) => setForm({ ...form, proposedStallLocation: e.target.value })}
              placeholder="e.g. Clubhouse lobby / Main gate lawn"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>

          <div>
            <label className="block font-medium text-[#526658] mb-1">Indoor / Outdoor</label>
            <select
              value={form.stallPlacement}
              onChange={(e) => setForm({ ...form, stallPlacement: e.target.value as RecceStallPlacement })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="Outdoor">Outdoor</option>
              <option value="Indoor">Indoor</option>
              <option value="Both">Both Indoor & Outdoor</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#526658] mb-1">
              Space Dimensions (Length × Width ft)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={form.stallLengthFt}
                onChange={(e) => setForm({ ...form, stallLengthFt: e.target.value })}
                placeholder="L (ft)"
                className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
              />
              <input
                type="text"
                value={form.stallWidthFt}
                onChange={(e) => setForm({ ...form, stallWidthFt: e.target.value })}
                placeholder="W (ft)"
                className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-medium text-[#526658] mb-1">Stall Space Availability Notes</label>
            <input
              type="text"
              value={form.stallSpaceAvailability}
              onChange={(e) => setForm({ ...form, stallSpaceAvailability: e.target.value })}
              placeholder="e.g. Weekends 6:30 AM – 10:30 AM"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#526658] mb-1">
              Dimension Summary Override (Optional)
            </label>
            <input
              type="text"
              value={form.stallDimensionsText}
              onChange={(e) => setForm({ ...form, stallDimensionsText: e.target.value })}
              placeholder="e.g. 10x10 canopy + chiller table"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
        </div>

        {/* Permissions Checkboxes */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-1 text-xs">
          <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] cursor-pointer">
            <input
              type="checkbox"
              checked={form.brandingPermission}
              onChange={(e) => setForm({ ...form, brandingPermission: e.target.checked })}
              className="accent-[#166534]"
            />
            <span className="font-medium text-[#111C14]">Branding Allowed</span>
          </label>
          {category === 'Community' && (
            <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] cursor-pointer">
              <input
                type="checkbox"
                checked={form.canopyPermission}
                onChange={(e) => setForm({ ...form, canopyPermission: e.target.checked })}
                className="accent-[#166534]"
              />
              <span className="font-medium text-[#111C14]">Canopy Allowed</span>
            </label>
          )}
          {category === 'Gym' && (
            <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] cursor-pointer">
              <input
                type="checkbox"
                checked={form.promotionalActivityPermission}
                onChange={(e) =>
                  setForm({ ...form, promotionalActivityPermission: e.target.checked })
                }
                className="accent-[#166534]"
              />
              <span className="font-medium text-[#111C14]">Promo Activity</span>
            </label>
          )}
          {category === 'Retail Store' && (
            <>
              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.productDisplayPermission}
                  onChange={(e) =>
                    setForm({ ...form, productDisplayPermission: e.target.checked })
                  }
                  className="accent-[#166534]"
                />
                <span className="font-medium text-[#111C14]">Product Display</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.samplingPermission}
                  onChange={(e) => setForm({ ...form, samplingPermission: e.target.checked })}
                  className="accent-[#166534]"
                />
                <span className="font-medium text-[#111C14]">Sampling Allowed</span>
              </label>
            </>
          )}
        </div>

        {/* Photo Uploader */}
        <div className="space-y-2.5 pt-2 border-t border-[#E2EAE3]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#111C14] flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-[#166534]" />
              Proposed Location Photos ({photoUrls.length}/15)
            </label>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F0F7F2] border border-[#166534]/30 text-[#166534] text-xs font-medium hover:bg-[#DCFCE7] cursor-pointer">
              {uploadingPhotos ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{uploadingPhotos ? 'Uploading...' : 'Upload Site Photos'}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={uploadingPhotos}
                onChange={(e) => {
                  handlePhotoUpload(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
          {photoStatusMsg && <p className="text-[11px] text-[#166534]">{photoStatusMsg}</p>}
          {photoUrls.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-6 gap-2.5">
              {photoUrls.map((url, idx) => (
                <div
                  key={`${url}-${idx}`}
                  className="relative group rounded-lg overflow-hidden border border-[#E2EAE3] aspect-square bg-[#F8FAF8]"
                >
                  <DriveMediaImg
                    fileUrl={url}
                    driveWebViewLink={photoDriveLinks[idx] || null}
                    alt={`Recce photo ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrls((prev) => prev.filter((_, i) => i !== idx));
                      setPhotoDriveLinks((prev) => prev.filter((_, i) => i !== idx));
                    }}
                    className="absolute top-1 right-1 p-1 rounded bg-black/70 text-white opacity-90 hover:bg-[#DC2626] cursor-pointer"
                    title="Remove photo"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="text-xs">
          <label className="block font-medium text-[#526658] mb-1">Remarks / Field Observations</label>
          <textarea
            rows={3}
            value={form.remarks}
            onChange={(e) => setForm({ ...form, remarks: e.target.value })}
            placeholder="Record visibility notes, society committee feedback, footfall timing peaks, or entry gate rules..."
            className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
          />
        </div>
      </section>

      {/* SECTION D: Electricity & Facilities */}
      <section className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="border-b border-[#E2EAE3] pb-2.5">
          <h4 className="text-sm font-semibold text-[#111C14]">
            Section D — Electricity & Site Facilities
          </h4>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          {[
            { key: 'electricityAvailable', label: 'Electricity Available' },
            { key: 'electricityProvidedByCommunity', label: 'Provided by Venue' },
            { key: 'powerSocketNearStall', label: 'Socket Near Stall' },
            { key: 'waterAvailability', label: 'Water Available' },
            { key: 'rainProtection', label: 'Rain Shelter' },
            { key: 'parkingAvailability', label: 'Parking Available' },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2 p-2.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean((form as any)[item.key])}
                onChange={(e) => setForm({ ...form, [item.key]: e.target.checked })}
                className="accent-[#166534]"
              />
              <span className="font-medium text-[#111C14]">{item.label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-medium text-[#526658] mb-1">
              Additional Electricity Charges (If Any)
            </label>
            <input
              type="text"
              value={form.additionalElectricityCharges}
              onChange={(e) => setForm({ ...form, additionalElectricityCharges: e.target.value })}
              placeholder="e.g. Included in rent / INR 500 per day"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#526658] mb-1">Other Facilities</label>
            <input
              type="text"
              value={form.otherFacilities}
              onChange={(e) => setForm({ ...form, otherFacilities: e.target.value })}
              placeholder="Tables, chairs, storage room, Wi-Fi..."
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
        </div>
      </section>

      {/* SECTION E: Commercial Terms (+ Restricted Banking Vault for Full-Timers/Finance) */}
      <section className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="border-b border-[#E2EAE3] pb-2.5">
          <h4 className="text-sm font-semibold text-[#111C14]">
            {fullTimer
              ? 'Section E — Commercial Charges & Payment Details'
              : 'Section E — Venue Rental & Commercial Terms Quote'}
          </h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
          <div>
            <label className="block font-medium text-[#526658] mb-1">Commercial Status</label>
            <select
              value={form.commercialStatus}
              onChange={(e) =>
                setForm({ ...form, commercialStatus: e.target.value as RecceCommercialStatus })
              }
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="Free">Free / Zero Rental</option>
              <option value="Paid">Paid Stall Rental</option>
              <option value="Negotiable">Negotiable</option>
              <option value="Barter">Barter / Product Sampling</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#526658] mb-1">
              Stall Rental / Charges (INR)
            </label>
            <input
              type="number"
              min={0}
              value={form.stallRentalCharges}
              onChange={(e) =>
                setForm({
                  ...form,
                  stallRentalCharges: e.target.value === '' ? '' : Number(e.target.value),
                })
              }
              placeholder="e.g. 5000"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-[#526658] mb-1">Security Deposit (INR)</label>
            <input
              type="number"
              min={0}
              value={form.securityDeposit}
              onChange={(e) =>
                setForm({
                  ...form,
                  securityDeposit: e.target.value === '' ? '' : Number(e.target.value),
                })
              }
              placeholder="0"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-[#526658] mb-1">Payment Frequency</label>
            <input
              type="text"
              value={form.paymentFrequency}
              onChange={(e) => setForm({ ...form, paymentFrequency: e.target.value })}
              placeholder="Per Event / Monthly"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#526658] mb-1">Payment Mode</label>
            <input
              type="text"
              value={form.paymentMode}
              onChange={(e) => setForm({ ...form, paymentMode: e.target.value })}
              placeholder="NEFT / UPI / Cheque"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
        </div>

        {/* Restricted Bank Details Vault (Full-Timers / Leadership / Finance only — hidden from Interns) */}
        {fullTimer && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <Lock className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              <div>
                <h5 className="text-xs font-semibold text-[#78350F]">
                  Restricted Banking & Tax Details (Finance Vault)
                </h5>
                <p className="text-[11px] text-[#92400E] mt-0.5">
                  Stored in an isolated subcollection. Only authorized Leadership & Finance users can view, edit, or export saved bank account details.
                </p>
              </div>
            </div>
            {canAccessFinance && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#166534]">
                <ShieldCheck className="w-3.5 h-3.5" /> Finance Read/Write Authorized
              </span>
            )}
          </div>

          {isEditing && editingRecce?.hasRestrictedBankDetails && !canAccessFinance ? (
            <div className="p-3 rounded-lg bg-white/80 border border-[#FCD34D] text-[11px] text-[#78350F] flex items-center gap-2">
              <Info className="w-4 h-4 shrink-0" />
              <span>
                Bank account details are already securely stored for this location. Viewing or modifying saved bank details requires Management / Finance authorization.
              </span>
            </div>
          ) : loadingBank ? (
            <div className="text-xs text-[#92400E] py-2">Loading restricted payment record...</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-[#78350F] mb-1">Account Holder Name</label>
                <input
                  type="text"
                  value={bankForm.accountHolderName || ''}
                  onChange={(e) => setBankForm({ ...bankForm, accountHolderName: e.target.value })}
                  placeholder="Association / Vendor Name"
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#78350F] mb-1">Bank Name</label>
                <input
                  type="text"
                  value={bankForm.bankName || ''}
                  onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                  placeholder="e.g. HDFC Bank"
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#78350F] mb-1">Account Number</label>
                <input
                  type="text"
                  value={bankForm.accountNumber || ''}
                  onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                  placeholder="Bank account number"
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-[#78350F] mb-1">IFSC Code</label>
                <input
                  type="text"
                  value={bankForm.ifscCode || ''}
                  onChange={(e) =>
                    setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g. HDFC0001234"
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-medium text-[#78350F] mb-1">UPI ID (Optional)</label>
                <input
                  type="text"
                  value={bankForm.upiId || ''}
                  onChange={(e) => setBankForm({ ...bankForm, upiId: e.target.value })}
                  placeholder="merchant@okicici"
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#78350F] mb-1">GST Details (Optional)</label>
                <input
                  type="text"
                  value={bankForm.gstDetails || ''}
                  onChange={(e) =>
                    setBankForm({ ...bankForm, gstDetails: e.target.value.toUpperCase() })
                  }
                  placeholder="36XXXXX1234X1Z5"
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-medium text-[#78350F] mb-1">Payment Due Date</label>
                <input
                  type="date"
                  value={bankForm.paymentDueDate || ''}
                  onChange={(e) => setBankForm({ ...bankForm, paymentDueDate: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#78350F] mb-1">Payment Terms</label>
                <input
                  type="text"
                  value={bankForm.paymentTerms || ''}
                  onChange={(e) => {
                    setBankForm({ ...bankForm, paymentTerms: e.target.value });
                    setForm((prev) => ({ ...prev, paymentTermsSummary: e.target.value }));
                  }}
                  placeholder="e.g. 50% advance, 50% post event"
                  className="w-full px-3 py-2 bg-white border border-[#FDE68A] rounded-lg"
                />
              </div>
            </div>
          )}
        </div>
        )}
      </section>

      {/* Action Footer */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-lg border border-[#E2EAE3] text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer"
        >
          Cancel
        </button>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={submitting || uploadingPhotos}
            onClick={() => handleSubmit(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#166534] text-[#166534] bg-[#F0F7F2] hover:bg-[#DCFCE7] text-xs font-medium disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            Save as Draft
          </button>
          <button
            type="button"
            disabled={submitting || uploadingPhotos}
            onClick={() => handleSubmit(false)}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#166534] text-white hover:bg-[#14532D] text-xs font-medium disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {isEditing ? 'Update Recce Record' : 'Submit Recce'}
          </button>
        </div>
      </div>
    </div>
  );
};
