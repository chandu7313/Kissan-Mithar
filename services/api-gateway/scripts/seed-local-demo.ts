/**
 * LOCAL-ONLY demo dataset for UI development and end-to-end testing.
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5432/kissan_local npm run seed:local-demo
 *
 * Adds farmers, devices, fertilizer / disease / labour requests, Agri Bazaar
 * listings & buyer requests, partnership requests, catalogue products, orders
 * and payment transactions. Idempotent: rows use fixed `demo-*` ids and are
 * upserted. REFUSES to run unless DATABASE_URL points at localhost/127.0.0.1.
 */
const url = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1)(:|\/)/.test(url)) {
  console.error('⛔ seed-local-demo refuses to run: DATABASE_URL must point at localhost / 127.0.0.1');
  process.exit(1);
}

let prisma: any;

const days = (n: number) => new Date(Date.now() - n * 86_400_000);
const pick = <T>(arr: T[], i: number) => arr[i % arr.length];

const VILLAGES = [
  { village: 'Kothur', district: 'Rangareddy', state: 'Telangana', lat: 17.15, lng: 78.28 },
  { village: 'Narayanpet', district: 'Narayanpet', state: 'Telangana', lat: 16.74, lng: 77.5 },
  { village: 'Madanapalle', district: 'Annamayya', state: 'Andhra Pradesh', lat: 13.55, lng: 78.5 },
  { village: 'Hosakote', district: 'Bengaluru Rural', state: 'Karnataka', lat: 13.07, lng: 77.8 },
  { village: 'Guntur Rural', district: 'Guntur', state: 'Andhra Pradesh', lat: 16.3, lng: 80.44 },
  { village: 'Warangal East', district: 'Hanumakonda', state: 'Telangana', lat: 17.97, lng: 79.6 },
];
const NAMES = [
  'Ramesh Goud', 'Lakshmi Devi', 'Venkatesh Reddy', 'Sunitha Bai', 'Mallesh Yadav', 'Padma Kumari',
  'Srinivas Rao', 'Anjali Patil', 'Raju Naik', 'Kavya Shetty', 'Narsimha Chary', 'Bhavani Reddy',
  'Prakash Gowda', 'Sarojini Amma', 'Harish Kumar', 'Deepa Naidu', 'Yadagiri Mudiraj', 'Swathi Rani',
];
const CROPS = ['Mango', 'Cotton', 'Paddy', 'Chilli', 'Tomato', 'Groundnut', 'Maize', 'Turmeric'];

async function main() {
  ({ prisma } = await import('../src/config/db.js'));
  const experts = await prisma.expert.findMany({ select: { id: true } });

  // ---------------------------------------------------------------- farmers
  const farmerIds: string[] = [];
  for (let i = 0; i < NAMES.length; i++) {
    const v = pick(VILLAGES, i);
    const id = `demo-farmer-${String(i + 1).padStart(2, '0')}`;
    farmerIds.push(id);
    await prisma.farmer.upsert({
      where: { id },
      update: {},
      create: {
        id,
        firebaseUid: `demo_uid_${i + 1}`,
        phoneNumber: `+9190000${String(10000 + i).slice(-5)}`,
        name: NAMES[i],
        village: v.village,
        district: v.district,
        state: v.state,
        landAcres: Math.round((1.5 + (i * 1.7) % 12) * 10) / 10,
        primaryCrop: pick(CROPS, i),
        languageCode: pick(['te', 'en', 'kn', 'hi'], i),
        createdAt: days(170 - i * 9),
      },
    });
    if (i % 2 === 0) {
      await prisma.device.upsert({
        where: { fcmToken: `demo-fcm-${i}` },
        update: {},
        create: { farmerId: id, fcmToken: `demo-fcm-${i}`, platform: i % 4 ? 'android' : 'ios', lastActive: days(i % 9) },
      });
    }
  }

  const gps = (i: number) => {
    const v = pick(VILLAGES, i);
    return { latitude: v.lat + i * 0.01, longitude: v.lng + i * 0.01, accuracy: 12, address: `${v.village} main road`, village: v.village, district: v.district, state: v.state };
  };

  // ---------------------------------------------------------------- fertilizer
  const fertStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'EXPERT_ASSIGNED', 'PLAN_READY', 'COMPLETED', 'SUBMITTED', 'UNDER_REVIEW', 'CANCELLED'] as const;
  for (let i = 0; i < 10; i++) {
    const id = `demo-fert-${i + 1}`;
    const status = pick([...fertStatuses], i);
    await prisma.fertilizerRequest.upsert({
      where: { id },
      update: {},
      create: {
        id,
        farmerId: pick(farmerIds, i),
        expertId: ['EXPERT_ASSIGNED', 'PLAN_READY', 'COMPLETED'].includes(status) && experts.length ? pick(experts, i).id : null,
        status,
        cropType: pick(CROPS, i + 1),
        cropAge: pick(['30 days', '2 months', '4 years', 'Flowering'], i),
        landAcres: 2 + (i % 5),
        soilType: pick(['Red loam', 'Black cotton', 'Sandy loam', 'Alluvial'], i),
        problemCategory: pick(['Yellowing leaves', 'Low yield', 'Stunted growth', 'Nutrient planning'], i),
        issueDescription: 'Leaves turning pale from the bottom; growth slower than neighbouring fields.',
        photos: [],
        gps: gps(i),
        irrigationType: pick(['Drip', 'Flood', 'Rainfed', 'Sprinkler'], i),
        submittedAt: days(i * 15 + 1),
      },
    });
  }

  // ---------------------------------------------------------------- disease
  const disStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'EXPERT_ASSIGNED', 'DIAGNOSED', 'COMPLETED', 'SUBMITTED'] as const;
  for (let i = 0; i < 9; i++) {
    const id = `demo-dis-${i + 1}`;
    const status = pick([...disStatuses], i);
    await prisma.diseaseRequest.upsert({
      where: { id },
      update: {},
      create: {
        id,
        farmerId: pick(farmerIds, i + 3),
        expertId: ['EXPERT_ASSIGNED', 'DIAGNOSED', 'COMPLETED'].includes(status) && experts.length ? pick(experts, i).id : null,
        status,
        cropType: pick(['Chilli', 'Tomato', 'Cotton', 'Paddy', 'Mango'], i),
        cropAge: pick(['Vegetative', 'Flowering', 'Fruiting'], i),
        affectedPart: pick(['Leaves', 'Stem', 'Fruit', 'Whole Plant'], i),
        symptomDescription: pick([
          'Leaf curling with white specks under leaves',
          'Brown lesions spreading on lower leaves',
          'Fruit rot after recent rains',
          'Wilting plants in patches',
        ], i),
        photos: [],
        gps: gps(i + 2),
        spreadRate: pick(['Spreading fast (2 days)', 'Moderate', 'Isolated'], i),
        submittedAt: days(i * 17 + 2),
      },
    });
  }

  // ---------------------------------------------------------------- labour
  const labStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'LABOURERS_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'] as const;
  const tasks = ['HARVESTING', 'SPRAYING', 'WEEDING', 'TRANSPLANTING', 'PRUNING', 'SOWING'] as const;
  for (let i = 0; i < 10; i++) {
    const id = `demo-lab-${i + 1}`;
    await prisma.labourRequest.upsert({
      where: { id },
      update: {},
      create: {
        id,
        farmerId: pick(farmerIds, i + 5),
        status: pick([...labStatuses], i),
        taskType: pick([...tasks], i),
        taskDescription: 'Need a skilled team for the field; work starts early morning.',
        cropType: pick(CROPS, i + 2),
        landAcres: 3 + (i % 6),
        labourersRequired: 4 + (i % 8),
        preferredStartDate: days(-((i % 7) + 2)),
        durationDays: 2 + (i % 5),
        dailyWage: 450 + (i % 4) * 50,
        mealsProvided: i % 2 === 0,
        transportProvided: i % 3 === 0,
        gps: gps(i + 1),
        urgency: pick(['NORMAL', 'URGENT', 'LOW', 'CRITICAL'], i),
        submittedAt: days(i * 14 + 1),
      },
    });
  }

  // ---------------------------------------------------------------- Agri Bazaar
  const produce = [
    { p: 'Mango', v: 'Banganapalli', u: 'tonne', price: 42000 },
    { p: 'Chilli', v: 'Teja (dry)', u: 'quintal', price: 19500 },
    { p: 'Turmeric', v: 'Salem', u: 'quintal', price: 13800 },
    { p: 'Tomato', v: 'Hybrid', u: 'kg', price: 22 },
    { p: 'Groundnut', v: 'K-6', u: 'quintal', price: 6400 },
    { p: 'Cotton', v: 'BT Long staple', u: 'quintal', price: 7100 },
  ];
  for (let i = 0; i < 12; i++) {
    const v = pick(VILLAGES, i);
    const item = pick(produce, i);
    const id = `demo-listing-${i + 1}`;
    await prisma.agriProductListing.upsert({
      where: { id },
      update: {},
      create: {
        id,
        sellerId: pick(farmerIds, i),
        productName: item.p,
        variety: item.v,
        minQuantity: 2 + (i % 4),
        maxQuantity: 10 + (i % 6) * 5,
        quantityUnit: item.u,
        price: item.price,
        priceUnit: `per ${item.u}`,
        locationName: `${v.village}, ${v.district}`,
        village: v.village,
        district: v.district,
        state: v.state,
        latitude: v.lat,
        longitude: v.lng,
        photos: [],
        status: pick(['ACTIVE', 'ACTIVE', 'IN_NEGOTIATION', 'PROCURED'] as const, i),
        createdAt: days(i * 2),
      },
    });
  }
  const reqStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'SOURCING_IN_PROGRESS', 'SUPPLIER_IDENTIFIED', 'PROCUREMENT_IN_PROGRESS', 'DELIVERED'] as const;
  for (let i = 0; i < 8; i++) {
    const v = pick(VILLAGES, i + 2);
    const item = pick(produce, i + 1);
    const id = `demo-request-${i + 1}`;
    await prisma.agriProductRequest.upsert({
      where: { id },
      update: {},
      create: {
        id,
        buyerId: pick(farmerIds, i + 7),
        productName: item.p,
        variety: item.v,
        requiredQuantity: 5 + i * 3,
        quantityUnit: item.u,
        expectedPrice: Math.round(item.price * 0.95),
        priceUnit: `per ${item.u}`,
        locationName: `${v.village}, ${v.district}`,
        village: v.village,
        district: v.district,
        state: v.state,
        status: pick([...reqStatuses], i),
        createdAt: days(i * 2 + 1),
      },
    });
  }

  // ---------------------------------------------------------------- partnerships
  const orgs = [
    ['GreenGrow Agri Inputs Pvt Ltd', 'Input Supplier', 'Product Distribution'],
    ['Deccan FPO Federation', 'Farmer Producer Organisation', 'Procurement Partnership'],
    ['AgriSense Labs', 'AgriTech Startup', 'Technology Integration'],
    ['Telangana Horticulture Mission', 'Government Body', 'Government Scheme'],
    ['NABARD Rural Desk', 'Financial Institution', 'Credit & Insurance'],
    ['Krishi Vigyan Kendra Warangal', 'Research Institute', 'Research & Training'],
  ];
  const reviewStates = ['NEW', 'UNDER_REVIEW', 'NEEDS_INFORMATION', 'ACCEPTED', 'NEW', 'REJECTED'] as const;
  for (let i = 0; i < orgs.length; i++) {
    const [company, orgType, category] = orgs[i];
    const id = `demo-collab-${i + 1}`;
    await prisma.collaborationRequest.upsert({
      where: { id },
      update: {},
      create: {
        id,
        referenceId: `KM-COL-2026-${String(100 + i)}`,
        companyName: company,
        contactPerson: pick(['Arjun Mehta', 'Priya Nair', 'Kiran Rao', 'Farah Khan', 'Vivek Iyer', 'Meena Das'], i),
        officialEmail: `partnerships${i + 1}@example.org`,
        phoneNumber: `+9198480${String(20000 + i)}`,
        organizationType: orgType,
        collaborationCategory: category,
        state: pick(['Telangana', 'Andhra Pradesh', 'Karnataka'], i),
        cityDistrict: pick(['Hyderabad', 'Vijayawada', 'Bengaluru'], i),
        website: `https://example.org/${i + 1}`,
        proposalDescription:
          'We would like to partner with Kissan Mithar to reach smallholder farmers with verified inputs, advisory and market linkages across our operating districts.',
        expectedOutcomes: 'Pilot with 500 farmers in two districts within one season.',
        verificationStatus: pick(['NOT_VERIFIED', 'IN_PROGRESS', 'VERIFIED', 'VERIFIED', 'NOT_VERIFIED', 'VERIFICATION_FAILED'] as const, i),
        reviewStatus: reviewStates[i],
        submittedAt: days(i * 4 + 1),
      },
    });
  }

  // ---------------------------------------------------------------- catalogue, orders, payments
  const products = [
    ['DEMO-SKU-DAP50', 'DAP 18:46:0', 'Coromandel', 'FERTILIZERS', '50 kg bag', 1350, 1450],
    ['DEMO-SKU-NEEM1', 'Neem Oil 10000 PPM', 'Godrej Agrovet', 'ORGANIC_INPUTS', '1 L', 520, 600],
    ['DEMO-SKU-SEED1', 'Hybrid Tomato Seeds', 'Syngenta', 'SEEDS', '10 g', 780, 850],
    ['DEMO-SKU-SPRY1', 'Battery Knapsack Sprayer', 'KisanKraft', 'FARM_MACHINERY_TOOLS', '16 L', 3200, 3900],
    ['DEMO-SKU-DRIP1', 'Drip Irrigation Kit (1 acre)', 'Jain Irrigation', 'IRRIGATION_EQUIPMENT', '1 kit', 18500, 21000],
  ] as const;
  const productIds: Record<string, string> = {};
  for (const [sku, name, brand, category, pack, price, mrp] of products) {
    const p = await prisma.productCatalog.upsert({
      where: { sku },
      update: {},
      create: {
        sku,
        name,
        brand,
        category: category as any,
        packagingSize: pack,
        unit: pack.split(' ').slice(-1)[0],
        price,
        mrp,
        discountPercent: Math.round(((mrp - price) / mrp) * 100),
        stockQuantity: 40 + name.length,
        applicableCrops: ['Paddy', 'Cotton', 'Chilli'],
        imageUrls: [],
        description: `${name} by ${brand}.`,
      },
    });
    productIds[sku] = p.id;
  }
  const payStatuses = ['SUCCESS', 'PENDING', 'SUCCESS', 'FAILED', 'AUTHORIZED', 'SUCCESS', 'PENDING', 'REFUNDED'] as const;
  const gateways = ['UPI', 'CASH_ON_DELIVERY', 'RAZORPAY', 'UPI', 'RAZORPAY', 'CASH_ON_DELIVERY', 'CASH_ON_DELIVERY', 'UPI'] as const;
  for (let i = 0; i < 8; i++) {
    const [sku, name, , , pack, price] = pick([...products], i);
    const qty = 1 + (i % 3);
    const total = price * qty;
    const orderNumber = `KM-ORD-DEMO-${1001 + i}`;
    const order = await prisma.order.upsert({
      where: { orderNumber },
      update: {},
      create: {
        orderNumber,
        farmerId: pick(farmerIds, i + 2),
        totalAmount: total,
        deliveryFee: 49,
        finalAmount: total + 49,
        orderStatus: pick(['DELIVERED', 'PLACED', 'DISPATCHED', 'CANCELLED', 'CONFIRMED', 'DELIVERED', 'PROCESSING', 'DELIVERED'] as const, i),
        paymentStatus: payStatuses[i],
        paymentMethod: gateways[i],
        shippingAddress: { line1: 'Main road', village: pick(VILLAGES, i).village, district: pick(VILLAGES, i).district, pincode: '50000' + (i % 9) },
        placedAt: days(i * 3 + 1),
        items: { create: [{ productId: productIds[sku], productName: name, packaging: pack, quantity: qty, unitPrice: price, totalPrice: total }] },
      },
    });
    const ref = `DEMO-TXN-${1001 + i}`;
    await prisma.paymentTransaction.upsert({
      where: { transactionRef: ref },
      update: {},
      create: {
        orderId: order.id,
        transactionRef: ref,
        amount: total + 49,
        gateway: gateways[i],
        status: payStatuses[i],
        rawResponse: { provider: gateways[i], upiId: gateways[i] === 'UPI' ? 'farmer@upi' : undefined, code: 'DEMO' },
        createdAt: days(i * 3 + 1),
      },
    });
  }

  // ---------------------------------------------------------------- machinery fleet & labour groups
  const fleet = [
    ['Mahindra 575 DI Tractor', 'Tractor', 'Hanumakonda', 650, 'per Hour', '45 HP', 'Cultivator, Rotavator, MB Plough', 'Ramesh Agro Services', 'AVAILABLE', 4.9],
    ['John Deere 5050D 4WD', 'Tractor', 'Karimnagar', 800, 'per Hour', '50 HP', 'Rotavator, Disc Harrow', 'Sai Krishna Farm Equipments', 'RENTED', 4.8],
    ['Kartar 4000 Combine Harvester', 'Harvester', 'Nalgonda', 2600, 'per Acre', '101 HP', 'Paddy & wheat header', 'Lakshmi Harvesting Co.', 'AVAILABLE', 4.7],
    ['Garuda Agri Drone 10L', 'Drone Sprayer', 'Rangareddy', 450, 'per Acre', null, '10 L tank, RTK GPS', 'SkyKrishi Drone Services', 'AVAILABLE', 4.9],
    ['Shaktiman Rotavator 7ft', 'Rotavator', 'Narayanpet', 1800, 'per Day', null, '42 blades', 'Venkat Implements', 'MAINTENANCE', 4.5],
    ['VST Shakti 130 Power Tiller', 'Power Tiller', 'Guntur', 1200, 'per Day', '13 HP', 'Puddler, trailer', 'Guntur Agro Hire', 'AVAILABLE', 4.6],
  ] as const;
  for (let i = 0; i < fleet.length; i++) {
    const [name, category, district, rate, rateUnit, hp, impl, owner, status, rating] = fleet[i];
    await prisma.machineryAsset.upsert({
      where: { code: `MC-DEMO-${String(i + 1).padStart(3, '0')}` },
      update: {},
      create: {
        code: `MC-DEMO-${String(i + 1).padStart(3, '0')}`,
        name, category, district, rate, rateUnit, horsepower: hp, implementsAttached: impl,
        state: district === 'Guntur' ? 'Andhra Pradesh' : 'Telangana',
        yearModel: String(2019 + (i % 6)), ownerName: owner, ownerPhone: `+9198480${String(31000 + i)}`,
        status, rating, createdAt: days(40 - i * 5),
      },
    });
  }
  const teams = [
    ['Sri Laxmi Labour Group', 'Medak', 15, 550, 'Paddy, Cotton, Maize', 'Transplanting, Harvesting, De-weeding', 'Mallesh Goud', 'AVAILABLE', 8, 4.9],
    ['Raju Farmers Team', 'Nizamabad', 10, 500, 'Turmeric, Maize', 'Sowing, Weeding', 'Raju Naik', 'BUSY', 5, 4.6],
    ['Bhagya Women SHG Crew', 'Nirmal', 12, 480, 'Cotton, Chilli', 'Cotton picking, Chilli harvesting', 'Bhagya Lakshmi', 'AVAILABLE', 6, 4.8],
    ['Godavari Spray Specialists', 'Karimnagar', 6, 650, 'Paddy, Chilli', 'Pesticide spraying, Drone assist', 'Srinivas Chary', 'AVAILABLE', 9, 4.7],
    ['Krishna Delta Harvest Team', 'Guntur', 20, 600, 'Paddy, Chilli', 'Harvesting, Loading', 'Venkata Rao', 'BUSY', 11, 4.5],
  ] as const;
  for (let i = 0; i < teams.length; i++) {
    const [name, district, workers, wage, crops, spec, leader, status, exp, rating] = teams[i];
    await prisma.labourGroup.upsert({
      where: { code: `LG-DEMO-${String(i + 1).padStart(3, '0')}` },
      update: {},
      create: {
        code: `LG-DEMO-${String(i + 1).padStart(3, '0')}`,
        name, district, workersCount: workers, dailyWage: wage, crops, specialization: spec,
        state: district === 'Guntur' ? 'Andhra Pradesh' : 'Telangana',
        leaderName: leader, leaderPhone: `+9198480${String(41000 + i)}`, status, experienceYears: exp, rating,
        createdAt: days(35 - i * 6),
      },
    });
  }

  console.log('✓ Local demo dataset ready');
}

main()
  .catch((err) => {
    console.error('✗ seed-local-demo failed:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma?.$disconnect());
