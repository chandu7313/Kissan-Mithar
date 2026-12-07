import { prisma } from '../src/config/db.js';

/**
 * Seeds or updates the real test farmer account "RAM" in PostgreSQL so all
 * mobile services and end-to-end tests authenticate against a real DB record.
 */
async function seedRamFarmer() {
  const phoneNumber = '+919900112233';
  const firebaseUid = 'custom_auth_919900112233';

  const existing = await prisma.farmer.findUnique({ where: { phoneNumber } });

  const farmer = existing
    ? await prisma.farmer.update({
        where: { id: existing.id },
        data: {
          name: 'RAM',
          firebaseUid,
          farmerCode: existing.farmerCode || 'KM-FARM-RAM-001',
          village: existing.village || 'Siddipet',
          district: existing.district || 'Siddipet',
          state: existing.state || 'Telangana',
          landAcres: existing.landAcres && existing.landAcres > 0 ? existing.landAcres : 5.5,
          primaryCrop: existing.primaryCrop || 'Paddy',
          profileType: 'FARMER',
          registrationStatus: 'REGISTERED',
          verificationStatus: 'VERIFIED',
          dataEnvironment: 'PRODUCTION',
        },
      })
    : await prisma.farmer.create({
        data: {
          id: 'FARMER-RAM-001',
          firebaseUid,
          phoneNumber,
          name: 'RAM',
          farmerCode: 'KM-FARM-RAM-001',
          village: 'Siddipet',
          district: 'Siddipet',
          state: 'Telangana',
          landAcres: 5.5,
          primaryCrop: 'Paddy',
          languageCode: 'en',
          profileType: 'FARMER',
          registrationStatus: 'REGISTERED',
          verificationStatus: 'VERIFIED',
          dataEnvironment: 'PRODUCTION',
        },
      });

  console.log('✅ Seeded real farmer account in PostgreSQL:');
  console.log(
    JSON.stringify(
      {
        id: farmer.id,
        name: farmer.name,
        phoneNumber: farmer.phoneNumber,
        farmerCode: farmer.farmerCode,
        village: farmer.village,
        district: farmer.district,
        state: farmer.state,
        landAcres: farmer.landAcres,
        primaryCrop: farmer.primaryCrop,
        photoUrl: farmer.photoUrl,
      },
      null,
      2
    )
  );
}

seedRamFarmer()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('Failed to seed RAM farmer:', err);
    await prisma.$disconnect();
    process.exit(1);
  });
