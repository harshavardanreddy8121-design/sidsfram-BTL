export interface SidsFarmProduct {
  name: string;
  category: 'Milk' | 'Daily Pro+' | 'Curd' | 'Ghee' | 'Butter' | 'Paneer' | 'Beverages' | 'Cereals';
  packSize: string;
  priceInr: number;
  highlight: string;
}

export const SIDS_FARM_COMPANY = {
  brandName: "Sid's Farm",
  legalEntity: "Sid's Farm Private Limited",
  foundedYear: 2013,
  founder: 'Dr. Kishore Indukuri',
  founderCredentials: 'IIT Kharagpur alumnus, Ph.D. (University of Massachusetts Amherst), former Intel Quality Engineer',
  foundingStory:
    "Started in Hyderabad with 20 cows after Dr. Kishore Indukuri returned from the US and struggled to find pure, unadulterated milk for his two-year-old son, Siddharth ('Sid'). Guided by one standard: if it isn't safe for our own child, it isn't safe to deliver.",
  tagline: 'Pure, batch-tested dairy — No antibiotics. No induced hormones. No preservatives.',
  headquarters: 'Hyderabad, Telangana, India',
  website: 'https://sidsfarm.com',
  supportPhone: '+91 8008002152',
  operatingCities: ['Hyderabad', 'Bengaluru', 'Pune', 'Vijayawada'],
  panIndiaCategories: ['Ghee', 'Breakfast Cereals'],
  deliveryWindow: '4:00 AM – 7:30 AM (D2C Morning Subscription)',
  salesChannels: [
    "Sid's Farm Mobile App & Website (D2C Subscription)",
    'Quick Commerce (Zepto, Blinkit, Swiggy Instamart, BigBasket)',
    'Modern Retail & Supermarkets',
  ],
  scaleMetrics: [
    { label: 'Families Served Daily', value: '60,000+' },
    { label: 'Daily Quality Tests', value: '45+ Parameters (10,000+ tests/day)' },
    { label: 'Partner Farmers', value: '5,500+ across TS, AP, KA & MH' },
    { label: 'Cold-Chain Standard', value: 'Chilled within 2–3 hrs at 4°C' },
  ],
  qualityStandards: [
    'Every batch tested daily across 45+ parameters for antibiotics, induced hormones, preservatives, and adulterants.',
    'A2 Desi Cow Milk scientifically verified via RTPCR testing.',
    'Every Ghee batch verified via Gas Chromatography for zero adulteration or blended fats.',
    'Breakfast cereals batch-tested for 200+ pesticides and 7 heavy metals; zero refined sugar or maida.',
    'Daily batch-wise test results published transparently on product packs and online.',
  ],
};

export const SIDS_FARM_PRODUCTS: SidsFarmProduct[] = [
  // Milk
  {
    name: 'A2 Desi Cow Milk (500ml)',
    category: 'Milk',
    packSize: '500ml',
    priceInr: 75,
    highlight: 'Native desi cow milk, RTPCR-tested to verify A2 authenticity',
  },
  {
    name: 'Buffalo Milk (500ml)',
    category: 'Milk',
    packSize: '500ml',
    priceInr: 60,
    highlight: 'Rich, creamy buffalo milk that forms thick natural malai and curd',
  },
  {
    name: 'Double Toned A2 Buffalo Milk (500ml)',
    category: 'Milk',
    packSize: '500ml',
    priceInr: 44,
    highlight: 'Lower-fat smooth buffalo milk for calorie-conscious households',
  },
  {
    name: 'Cow Milk (500ml)',
    category: 'Milk',
    packSize: '500ml',
    priceInr: 42,
    highlight: 'Balanced everyday family cow milk, light on the stomach',
  },
  {
    name: 'Toned Milk (500ml)',
    category: 'Milk',
    packSize: '500ml',
    priceInr: 36,
    highlight: 'Light everyday milk for tea, coffee, and daily nutrition',
  },
  {
    name: 'Skim Milk (500ml)',
    category: 'Milk',
    packSize: '500ml',
    priceInr: 32,
    highlight: 'Clean milk protein without excess fat for fitness and active lifestyles',
  },

  // Daily Pro+
  {
    name: 'High Protein Milk (250ml)',
    category: 'Daily Pro+',
    packSize: '250ml',
    priceInr: 100,
    highlight: '25g protein per 250ml (3x regular milk); no added whey or chalky aftertaste',
  },
  {
    name: 'High Protein Toned Milk (500ml)',
    category: 'Daily Pro+',
    packSize: '500ml',
    priceInr: 38,
    highlight: 'Everyday protein-enriched toned milk for family nutrition',
  },
  {
    name: 'High Protein Curd',
    category: 'Daily Pro+',
    packSize: 'Tub',
    priceInr: 99,
    highlight: '25g protein per tub (2x regular curd) with natural homemade texture',
  },

  // Curd
  {
    name: 'Tub Curd (1kg)',
    category: 'Curd',
    packSize: '1kg',
    priceInr: 140,
    highlight: 'Family-size thick set curd for daily meals, raita, and chaas',
  },
  {
    name: 'Buffalo Cup Curd (400g)',
    category: 'Curd',
    packSize: '400g',
    priceInr: 85,
    highlight: 'Thick, rich set curd made from pure batch-tested buffalo milk',
  },
  {
    name: 'Probiotic Cup Curd',
    category: 'Curd',
    packSize: 'Cup',
    priceInr: 80,
    highlight: '10^8 CFU live probiotic cultures per 100g (Bifidobacterium & L. acidophilus)',
  },
  {
    name: 'Cow Cup Curd (400ml)',
    category: 'Curd',
    packSize: '400ml',
    priceInr: 75,
    highlight: 'Mild, smooth cow milk curd, gentle on digestion',
  },
  {
    name: 'Curd Pouch (500ml)',
    category: 'Curd',
    packSize: '500ml',
    priceInr: 55,
    highlight: 'Smooth, creamy homemade-style curd free of preservatives',
  },
  {
    name: 'Buffalo Cup Curd (85g)',
    category: 'Curd',
    packSize: '85g',
    priceInr: 20,
    highlight: 'Single-serve thick curd cup for lunchboxes and travel',
  },

  // Paneer
  {
    name: 'Malai Paneer (200g)',
    category: 'Paneer',
    packSize: '200g',
    priceInr: 140,
    highlight: 'Fresh, soft, high-protein paneer crafted from pure farm milk with zero preservatives',
  },

  // Ghee
  {
    name: 'Cow Ghee Spout Pack',
    category: 'Ghee',
    packSize: 'Spout Pack',
    priceInr: 959,
    highlight: 'Easy-pour kitchen spout pack; Gas Chromatography purity tested',
  },
  {
    name: 'Desi Cow Ghee',
    category: 'Ghee',
    packSize: 'Jar',
    priceInr: 879,
    highlight: 'Pure A2 milk fat from native desi cows; Gas Chromatography purity verified',
  },
  {
    name: 'Buffalo Ghee Spout Pack',
    category: 'Ghee',
    packSize: 'Spout Pack',
    priceInr: 879,
    highlight: 'Mess-free spout pack for traditional cooking and sweets',
  },
  {
    name: 'Cow Ghee (500ml)',
    category: 'Ghee',
    packSize: '500ml',
    priceInr: 516,
    highlight: 'Aromatic, granular cow ghee tested via Gas Chromatography (Pan-India shipping)',
  },
  {
    name: 'Buffalo Ghee (500ml)',
    category: 'Ghee',
    packSize: '500ml',
    priceInr: 476,
    highlight: 'Pure, granular buffalo ghee tested for zero blended fats',
  },

  // Butter
  {
    name: 'Cultured Buffalo Butter',
    category: 'Butter',
    packSize: 'Pack',
    priceInr: 230,
    highlight: 'Traditionally cultured rich white buffalo butter',
  },
  {
    name: 'Salted Cow Butter',
    category: 'Butter',
    packSize: 'Pack',
    priceInr: 90,
    highlight: 'Creamy, lightly salted table butter from tested cow milk',
  },
  {
    name: 'Salted Buffalo Butter',
    category: 'Butter',
    packSize: 'Pack',
    priceInr: 90,
    highlight: 'Soft, rich salted butter crafted from pure buffalo milk fat',
  },
  {
    name: 'Cultured Cow Butter',
    category: 'Butter',
    packSize: 'Pack',
    priceInr: 90,
    highlight: 'Cultured cow butter with zero preservatives or induced hormones',
  },

  // Beverages
  {
    name: 'Sweet Lassi',
    category: 'Beverages',
    packSize: 'Bottle / Cup',
    priceInr: 30,
    highlight: 'Smooth lassi made from tested dahi; zero refined sugar, colours, or preservatives',
  },
  {
    name: 'Buttermilk (Spiced)',
    category: 'Beverages',
    packSize: 'Bottle / Cup',
    priceInr: 20,
    highlight: 'Traditional spiced chaas with real ginger, lime, chilli & pure dahi',
  },
  {
    name: 'Butter Milk Pouch',
    category: 'Beverages',
    packSize: 'Pouch',
    priceInr: 15,
    highlight: 'Refreshing natural gut-friendly buttermilk pouch',
  },

  // Cereals
  {
    name: 'Honey Fruit & Nut Muesli',
    category: 'Cereals',
    packSize: 'Pack',
    priceInr: 152,
    highlight: 'Honey & jaggery sweetened grains/nuts; tested for 200+ pesticides & 7 heavy metals',
  },
  {
    name: 'Choco Ragi Crunchers',
    category: 'Cereals',
    packSize: 'Pack',
    priceInr: 152,
    highlight: 'Calcium-rich ragi, real cocoa & unrefined jaggery; no maida or refined sugar',
  },
  {
    name: 'Mango Millet Pops',
    category: 'Cereals',
    packSize: 'Pack',
    priceInr: 152,
    highlight: 'Freeze-dried Alphonso mango & millet pops; zero artificial flavours or preservatives',
  },
];

export const SIDS_PRODUCT_CATEGORIES = [
  'ALL',
  'Milk',
  'Daily Pro+',
  'Curd',
  'Paneer',
  'Ghee',
  'Butter',
  'Beverages',
  'Cereals',
] as const;
