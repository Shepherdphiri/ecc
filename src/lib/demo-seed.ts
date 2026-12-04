import { Product, WorkspaceState } from './types';

/**
 * Generic demo seed data only.
 * Zero real-world brands, zero hard-coded channel/brand enums in business logic.
 * Includes CPT / JHB / DBN DCs, supplier warehouse SOH, bundle components,
 * 18-month sales history matrix, blocked/limited items, and stale-source tracking.
 */
export function createDemoWorkspaceState(): WorkspaceState {
  const brands = [
    {
      id: 'brand-kestrel',
      name: 'Kestrel Home',
      aliases: ['KESTREL HOME', 'Kestrel', 'kestrel'],
      active: true,
      approvalStatus: 'approved' as const,
      mergedIntoId: null,
    },
    {
      id: 'brand-veld',
      name: 'Veld Appliances',
      aliases: ['VELD', 'Veld App'],
      active: true,
      approvalStatus: 'approved' as const,
      mergedIntoId: null,
    },
    {
      id: 'brand-highveld',
      name: 'Highveld Hardware',
      aliases: ['HIGHVELD', 'Highveld'],
      active: true,
      approvalStatus: 'approved' as const,
      mergedIntoId: null,
    },
    {
      id: 'brand-karoo',
      name: 'Karoo Living',
      aliases: ['KAROO', 'Karoo'],
      active: true,
      approvalStatus: 'approved' as const,
      mergedIntoId: null,
    },
    {
      id: 'brand-suggested-1',
      name: 'Savanna Cookware',
      aliases: ['SAVANNA COOKWARE'],
      active: false,
      approvalStatus: 'suggested' as const,
      mergedIntoId: null,
      discoveredInFile: 'nov_retail_orders.xlsx',
    },
  ];

  const categories = [
    { id: 'cat-appliances', name: 'Small Appliances', parentId: null, source: 'manual' as const },
    { id: 'cat-kettles', name: 'Kettles & Toasters', parentId: 'cat-appliances', source: 'manual' as const },
    { id: 'cat-heating', name: 'Heaters & Cooling', parentId: 'cat-appliances', source: 'manual' as const },
    { id: 'cat-homeware', name: 'Homeware & Storage', parentId: null, source: 'manual' as const },
    { id: 'cat-bins', name: 'Pedal & Utility Bins', parentId: 'cat-homeware', source: 'manual' as const },
    { id: 'cat-cables', name: 'Cables & Power', parentId: null, source: 'manual' as const },
    { id: 'cat-cleaning', name: 'Cleaning & Laundry', parentId: null, source: 'manual' as const },
  ];

  const channels = [
    {
      id: 'ch-mkt-a',
      code: 'TALM',
      name: 'National Marketplace A',
      type: 'marketplace' as const,
      idFieldName: 'TSIN',
      commissionPct: 12.0,
      feeModel: {
        fulfilmentFeePerUnit: 35,
        paymentGatewayPct: 0,
        storageFeeMonthly: 1200,
        notes: 'DC inbound + per-unit pick/pack fee',
      },
      activeStatuses: ['Buyable', 'Active'],
      exportColumns: ['TSIN', 'Channel SKU', 'CPT Qty Sending', 'JHB Qty Sending', 'DBN Qty Sending'],
      active: true,
    },
    {
      id: 'ch-mkt-b',
      code: 'MKT-B',
      name: 'Omni Retail Online',
      type: 'retail' as const,
      idFieldName: 'Offer SKU',
      commissionPct: 14.5,
      feeModel: {
        fulfilmentFeePerUnit: 28,
        paymentGatewayPct: 1.5,
        storageFeeMonthly: 0,
        notes: 'Drop-ship + retail margin rebate',
      },
      activeStatuses: ['Active', 'Listed'],
      exportColumns: ['Offer SKU', 'Title', 'Promo Price', 'Qty'],
      active: true,
    },
    {
      id: 'ch-own',
      code: 'OWN-ZA',
      name: 'Direct Storefront',
      type: 'own-store' as const,
      idFieldName: 'Variant SKU',
      commissionPct: 0,
      feeModel: {
        fulfilmentFeePerUnit: 65,
        paymentGatewayPct: 2.9,
        storageFeeMonthly: 0,
        notes: 'Courier flat-rate + gateway fee',
      },
      activeStatuses: ['Published', 'Active'],
      exportColumns: ['Variant SKU', 'Price', 'Compare At Price'],
      active: true,
    },
    {
      id: 'ch-intl',
      code: 'EXP-SADC',
      name: 'Regional Wholesale',
      type: 'international' as const,
      idFieldName: 'Buyer Code',
      commissionPct: 5.0,
      feeModel: {
        fulfilmentFeePerUnit: 18,
        paymentGatewayPct: 0,
        storageFeeMonthly: 0,
        notes: 'Cross-border palletised dispatch',
      },
      activeStatuses: ['Active'],
      exportColumns: ['Buyer Code', 'Std Code', 'Case Qty'],
      active: true,
    },
  ];

  const locations = [
    {
      id: 'loc-jhb-wh',
      code: 'WH-SOH',
      name: 'Supplier Central Warehouse',
      type: 'own-warehouse' as const,
      parentChannelId: null,
      demandSharePct: 0,
      active: true,
    },
    {
      id: 'loc-cpt-dc',
      code: 'CPT',
      name: 'Cape Town DC',
      type: 'channel-DC' as const,
      parentChannelId: 'ch-mkt-a',
      demandSharePct: 35,
      active: true,
    },
    {
      id: 'loc-jhb-dc',
      code: 'JHB',
      name: 'Johannesburg DC',
      type: 'channel-DC' as const,
      parentChannelId: 'ch-mkt-a',
      demandSharePct: 45,
      active: true,
    },
    {
      id: 'loc-dbn-dc',
      code: 'DBN',
      name: 'Durban DC',
      type: 'channel-DC' as const,
      parentChannelId: 'ch-mkt-a',
      demandSharePct: 20,
      active: true,
    },
    {
      id: 'loc-dbn-hub',
      code: 'MKT-B-DBN',
      name: 'Retail Online DBN Hub',
      type: 'FBA/FBM' as const,
      parentChannelId: 'ch-mkt-b',
      demandSharePct: 100,
      active: true,
    },
  ];

  const attributes = [
    {
      id: 'attr-wattage',
      key: 'wattage_w',
      label: 'Power Rating (W)',
      dataType: 'number' as const,
      options: [],
      categoryId: 'cat-appliances',
      required: false,
    },
    {
      id: 'attr-capacity',
      key: 'capacity_l',
      label: 'Capacity (Litres)',
      dataType: 'number' as const,
      options: [],
      categoryId: 'cat-homeware',
      required: false,
    },
    {
      id: 'attr-warranty',
      key: 'warranty_months',
      label: 'Warranty (Months)',
      dataType: 'select' as const,
      options: ['12', '24', '36'],
      categoryId: null,
      required: true,
    },
  ];

  const settings = {
    currency: 'ZAR',
    timezone: 'Africa/Johannesburg',
    fiscalYearStartMonth: 8,
    vatRate: 0.15,
    targetCoverDays: 30,
    replenishTriggerDays: 30,
    hardCoverCapDays: 35,
    salesWindowDays: 30 as const,
    lowCoverAlertDays: 7,
    marginWarningPct: 15,
    staleSourceThresholdDays: 2,
    excludedSaleStatuses: ['Cancelled', 'Returned', 'Refunded'],
  };

  const products: Product[] = [
    { stdCode: '00841-KTL', title: '1.7L Brushed Steel Kettle', brandId: 'brand-kestrel', categoryId: 'cat-kettles', status: 'Active', cost: 315, rrpIncVat: 699, packSize: 6, barcode: '0600987654321', attributes: { wattage_w: 2200, warranty_months: '24' } },
    { stdCode: '00842-TST', title: '2-Slice Matte Toaster', brandId: 'brand-kestrel', categoryId: 'cat-kettles', status: 'Active', cost: 270, rrpIncVat: 599, packSize: 6, barcode: '0600987654322', attributes: { wattage_w: 950, warranty_months: '24' } },
    { stdCode: '00843-BND', title: 'Breakfast Kettle & Toaster Combo Set', brandId: 'brand-kestrel', categoryId: 'cat-kettles', status: 'Active', cost: 585, rrpIncVat: 1199, packSize: 2, barcode: '0600987654323', attributes: { warranty_months: '24' }, isBundle: true },
    { stdCode: '00910-HTR', title: '11-Fin Oil Column Heater', brandId: 'brand-veld', categoryId: 'cat-heating', status: 'Active', cost: 980, rrpIncVat: 1899, packSize: 1, barcode: '0600987654880', attributes: { wattage_w: 2500, warranty_months: '24' } },
    { stdCode: '00912-FAN', title: '40cm Pedestal Mist Fan', brandId: 'brand-veld', categoryId: 'cat-heating', status: 'Active', cost: 640, rrpIncVat: 1349, packSize: 2, barcode: '0600987654882', attributes: { wattage_w: 75, warranty_months: '12' } },
    { stdCode: '00915-AFY', title: '6.5L Digital Air Fryer', brandId: 'brand-veld', categoryId: 'cat-appliances', status: 'Active', cost: 1050, rrpIncVat: 2199, packSize: 2, barcode: '0600987654885', attributes: { wattage_w: 1800, warranty_months: '24' } },
    { stdCode: '00918-BLD', title: '1000W Nutri-Blender Pro', brandId: 'brand-veld', categoryId: 'cat-appliances', status: 'Active', cost: 520, rrpIncVat: 1099, packSize: 4, barcode: '0600987654888', attributes: { wattage_w: 1000, warranty_months: '24' } },
    { stdCode: '00715-BIN', title: '45L Soft-Close Pedal Bin', brandId: 'brand-karoo', categoryId: 'cat-bins', status: 'Active', cost: 390, rrpIncVat: 849, packSize: 2, barcode: '0600987654111', attributes: { capacity_l: 45, warranty_months: '12' } },
    { stdCode: '00716-BIN', title: '30L Dual Recycling Bin', brandId: 'brand-karoo', categoryId: 'cat-bins', status: 'Active', cost: 440, rrpIncVat: 949, packSize: 2, barcode: '0600987654112', attributes: { capacity_l: 30, warranty_months: '12' } },
    { stdCode: '00720-ORG', title: '6pc Modular Pantry Canister Set', brandId: 'brand-karoo', categoryId: 'cat-homeware', status: 'Active', cost: 210, rrpIncVat: 499, packSize: 6, barcode: '0600987654120', attributes: { warranty_months: '12' } },
    { stdCode: '00725-DRY', title: '3-Tier Foldable Clothes Airer', brandId: 'brand-karoo', categoryId: 'cat-cleaning', status: 'Active', cost: 295, rrpIncVat: 649, packSize: 4, barcode: '0600987654125', attributes: { warranty_months: '12' } },
    { stdCode: '00730-MOP', title: 'Spin Microfibre Mop & Bucket', brandId: 'brand-karoo', categoryId: 'cat-cleaning', status: 'Active', cost: 225, rrpIncVat: 499, packSize: 4, barcode: '0600987654130', attributes: { warranty_months: '12' } },
    { stdCode: '00520-EXT', title: '5m Heavy Duty Surge Lead', brandId: 'brand-highveld', categoryId: 'cat-cables', status: 'Active', cost: 112, rrpIncVat: 289, packSize: 10, barcode: '0600987654520', attributes: { warranty_months: '36' } },
    { stdCode: '00522-SRG', title: '8-Way Multi-Plug Surge Protector', brandId: 'brand-highveld', categoryId: 'cat-cables', status: 'Active', cost: 145, rrpIncVat: 349, packSize: 8, barcode: '0600987654522', attributes: { warranty_months: '36' } },
    { stdCode: '00525-ADPT', title: 'High-Load Fridge Surge Guard', brandId: 'brand-highveld', categoryId: 'cat-cables', status: 'Inactive', cost: 160, rrpIncVat: 379, packSize: 10, barcode: '0600987654525', attributes: { warranty_months: '24' } },
    { stdCode: '00850-COF', title: '15-Bar Espresso Machine', brandId: 'brand-kestrel', categoryId: 'cat-appliances', status: 'Active', cost: 1450, rrpIncVat: 2899, packSize: 1, barcode: '0600987654850', attributes: { wattage_w: 1350, warranty_months: '24' } },
    { stdCode: '00855-IRN', title: '2400W Ceramic Steam Iron', brandId: 'brand-kestrel', categoryId: 'cat-cleaning', status: 'Active', cost: 245, rrpIncVat: 549, packSize: 6, barcode: '0600987654855', attributes: { wattage_w: 2400, warranty_months: '24' } },
    { stdCode: '00930-VAC', title: '1600W Bagless Cyclonic Vacuum', brandId: 'brand-veld', categoryId: 'cat-cleaning', status: 'Active', cost: 890, rrpIncVat: 1799, packSize: 2, barcode: '0600987654930', attributes: { wattage_w: 1600, warranty_months: '24' } },
  ];

  // Bundle explosion: Breakfast Combo explodes to 1x Kettle + 1x Toaster
  const bundleComponents = [
    { id: 'bc-1', bundleProductId: '00843-BND', componentProductId: '00841-KTL', qty: 1 },
    { id: 'bc-2', bundleProductId: '00843-BND', componentProductId: '00842-TST', qty: 1 },
  ];

  const listings = products.map((p, idx) => ({
    id: `lst-${p.stdCode}`,
    productId: p.stdCode,
    channelId: 'ch-mkt-a',
    channelSku: p.stdCode,
    externalId: p.stdCode === '00525-ADPT' ? null : String(91004400 + idx),
    status: p.stdCode === '00525-ADPT' ? 'Disabled' : 'Buyable',
    sellingPrice: p.rrpIncVat,
    rrp: Math.round(p.rrpIncVat * 1.08),
    leadTimeDays: p.cost > 800 ? 5 : 3,
    listingQuality: 90 + (idx % 9),
    disabledReason: p.stdCode === '00525-ADPT' ? 'NRCS LOA renewal pending' : null,
  }));

  // 18-month historical MonthlySales matrix (2025-07 to 2026-12) across products & channels
  const matrixMonths = [
    '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12',
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
    '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
  ];

  // Base monthly units per product on primary marketplace channel (drives 30d ROS & ABC Pareto)
  const prodMonthlyBase: Record<string, number> = {
    '00841-KTL': 420, // ~14/day (Class A hero)
    '00915-AFY': 310, // ~10.3/day (Class A hero)
    '00842-TST': 285, // ~9.5/day (Class A)
    '00522-SRG': 360, // ~12/day (Class A)
    '00715-BIN': 240, // ~8/day (Class A)
    '00850-COF': 95,  // ~3.2/day (Class A high ticket)
    '00910-HTR': 135, // ~4.5/day (Class A high ticket)
    '00843-BND': 120, // Bundle -> explodes +4/day each to Kettle & Toaster!
    '00930-VAC': 110, // Class B
    '00918-BLD': 145, // Class B
    '00520-EXT': 210, // Class B
    '00730-MOP': 160, // Class B
    '00855-IRN': 125, // Class B
    '00720-ORG': 130, // Class C
    '00716-BIN': 85,  // Class C
    '00912-FAN': 90,  // Class C
    '00725-DRY': 65,  // Class C
    '00525-ADPT': 0,  // Inactive
  };

  const monthlySales: WorkspaceState['monthlySales'] = [];
  matrixMonths.forEach((m, mIdx) => {
    const seasonal = m.endsWith('-11') ? 1.38 : m.endsWith('-12') ? 1.15 : 0.85 + ((mIdx % 4) * 0.06);
    products.forEach((p, pIdx) => {
      const base = prodMonthlyBase[p.stdCode] ?? 40;
      if (base <= 0) return;
      const units = Math.max(2, Math.round(base * seasonal * (0.94 + ((pIdx + mIdx) % 3) * 0.05)));
      monthlySales.push({
        id: `ms-mkta-${p.stdCode}-${m}`,
        productId: p.stdCode,
        channelId: 'ch-mkt-a',
        month: m,
        units,
        revenue: Math.round(units * p.rrpIncVat),
      });
    });

    // Secondary channels summary for Executive Overview
    [
      { ch: 'ch-mkt-b', rev: 340000, prod: '00910-HTR' },
      { ch: 'ch-own', rev: 215000, prod: '00715-BIN' },
      { ch: 'ch-intl', rev: 165000, prod: '00520-EXT' },
    ].forEach((sec) => {
      const revenue = Math.round(sec.rev * seasonal);
      monthlySales.push({
        id: `ms-${sec.ch}-${m}`,
        productId: sec.prod,
        channelId: sec.ch,
        month: m,
        units: Math.round(revenue / 720),
        revenue,
      });
    });
  });

  // Crafted stock snapshots across Supplier Warehouse (WH-SOH) and CPT / JHB / DBN DCs
  const dcConfig: Record<
    string,
    { wh: number; whComm: number; whOrder: number; cpt: number; cptWay: number; jhb: number; jhbWay: number; dbn: number; dbnWay: number }
  > = {
    '00841-KTL': { wh: 520, whComm: 60, whOrder: 400, cpt: 12, cptWay: 0, jhb: 28, jhbWay: 24, dbn: 0, dbnWay: 0 },       // Critical (<7d, DBN OOS), Full supply
    '00915-AFY': { wh: 140, whComm: 20, whOrder: 200, cpt: 8, cptWay: 0, jhb: 15, jhbWay: 0, dbn: 4, dbnWay: 0 },         // Critical (<7d), Partial supply (WH only 120 avail vs ~360 need)
    '00842-TST': { wh: 640, whComm: 40, whOrder: 300, cpt: 42, cptWay: 24, jhb: 55, jhbWay: 0, dbn: 18, dbnWay: 0 },     // Low stock (<30d), Full supply
    '00522-SRG': { wh: 980, whComm: 80, whOrder: 500, cpt: 0, cptWay: 0, jhb: 14, jhbWay: 12, dbn: 6, dbnWay: 0 },       // Critical (CPT OOS), Full supply
    '00715-BIN': { wh: 12, whComm: 12, whOrder: 180, cpt: 18, cptWay: 0, jhb: 22, jhbWay: 0, dbn: 9, dbnWay: 0 },        // Critical/Low, NONE supplier avail (0 WH avail)
    '00850-COF': { wh: 95, whComm: 5, whOrder: 60, cpt: 14, cptWay: 4, jhb: 20, jhbWay: 6, dbn: 8, dbnWay: 0 },          // Low stock (<30d), Full supply
    '00910-HTR': { wh: 260, whComm: 15, whOrder: 100, cpt: 65, cptWay: 0, jhb: 82, jhbWay: 10, dbn: 34, dbnWay: 0 },     // Healthy (30-35d)
    '00843-BND': { wh: 180, whComm: 10, whOrder: 100, cpt: 10, cptWay: 0, jhb: 14, jhbWay: 0, dbn: 6, dbnWay: 0 },       // Bundle low/critical
    '00930-VAC': { wh: 160, whComm: 10, whOrder: 80, cpt: 22, cptWay: 0, jhb: 30, jhbWay: 0, dbn: 12, dbnWay: 0 },       // Low stock (<30d) + JHB qty limited
    '00918-BLD': { wh: 310, whComm: 20, whOrder: 0, cpt: 55, cptWay: 10, jhb: 78, jhbWay: 15, dbn: 38, dbnWay: 0 },      // Healthy
    '00520-EXT': { wh: 1240, whComm: 90, whOrder: 400, cpt: 160, cptWay: 0, jhb: 210, jhbWay: 0, dbn: 95, dbnWay: 0 },   // Overstock (>35d)
    '00730-MOP': { wh: 410, whComm: 25, whOrder: 150, cpt: 24, cptWay: 0, jhb: 32, jhbWay: 0, dbn: 11, dbnWay: 0 },      // Low stock
    '00855-IRN': { wh: 290, whComm: 18, whOrder: 120, cpt: 44, cptWay: 12, jhb: 62, jhbWay: 18, dbn: 26, dbnWay: 6 },    // Healthy
    '00720-ORG': { wh: 380, whComm: 20, whOrder: 0, cpt: 110, cptWay: 0, jhb: 140, jhbWay: 0, dbn: 70, dbnWay: 0 },      // Overstock (>35d)
    '00716-BIN': { wh: 150, whComm: 10, whOrder: 60, cpt: 16, cptWay: 0, jhb: 25, jhbWay: 0, dbn: -3, dbnWay: 0 },       // Negative stock error at DBN!
    '00912-FAN': { wh: 195, whComm: 10, whOrder: 120, cpt: 26, cptWay: 0, jhb: 34, jhbWay: 0, dbn: 15, dbnWay: 0 },      // Low stock, Blocked at CPT
    '00725-DRY': { wh: 220, whComm: 12, whOrder: 0, cpt: 48, cptWay: 0, jhb: 60, jhbWay: 0, dbn: 28, dbnWay: 0 },        // Overstock
    '00525-ADPT': { wh: 145, whComm: 0, whOrder: 0, cpt: 18, cptWay: 0, jhb: 24, jhbWay: 0, dbn: 9, dbnWay: 0 },         // Inactive with stock + unmapped TSIN!
  };

  const stockSnapshots: WorkspaceState['stockSnapshots'] = [];
  for (const p of products) {
    const cfg = dcConfig[p.stdCode];
    if (!cfg) continue;
    stockSnapshots.push(
      { id: `stk-wh-${p.stdCode}`, productId: p.stdCode, locationId: 'loc-jhb-wh', onHand: cfg.wh, committed: cfg.whComm, onOrder: cfg.whOrder, inbound: 0, snapshotDate: '2026-12-04' },
      { id: `stk-cpt-${p.stdCode}`, productId: p.stdCode, locationId: 'loc-cpt-dc', onHand: cfg.cpt, committed: 0, onOrder: 0, inbound: cfg.cptWay, snapshotDate: '2026-12-04' },
      { id: `stk-jhb-${p.stdCode}`, productId: p.stdCode, locationId: 'loc-jhb-dc', onHand: cfg.jhb, committed: 0, onOrder: 0, inbound: cfg.jhbWay, snapshotDate: '2026-12-04' },
      { id: `stk-dbn-${p.stdCode}`, productId: p.stdCode, locationId: 'loc-dbn-dc', onHand: cfg.dbn, committed: 0, onOrder: 0, inbound: cfg.dbnWay, snapshotDate: '2026-12-04' }
    );
  }

  const replenishmentStates: WorkspaceState['replenishmentStates'] = [
    {
      productId: '00930-VAC',
      locationId: 'loc-jhb-dc',
      blocked: false,
      qtyLimit: 35,
      blockReason: 'DC pallet slot cap: max 35 units',
      qtySending: null,
      approved: false,
    },
    {
      productId: '00912-FAN',
      locationId: 'loc-cpt-dc',
      blocked: true,
      qtyLimit: 0,
      blockReason: 'DC over-capacity embargo until Dec 12',
      qtySending: 0,
      approved: false,
    },
  ];

  const orders: WorkspaceState['orders'] = [
    { id: 'ord-seed-1', orderId: 'ORD-88101', orderDate: '2026-12-01', channelId: 'ch-mkt-a', productId: '00841-KTL', qty: 38, grossSales: 26562, fees: { commission: 3187.44, fulfilment: 1330 }, netSales: 22044.56, saleStatus: 'Delivered', fulfilmentLocationId: 'loc-jhb-dc' },
    { id: 'ord-seed-2', orderId: 'ORD-88102', orderDate: '2026-12-01', channelId: 'ch-mkt-b', productId: '00910-HTR', qty: 12, grossSales: 22788, fees: { commission: 3304.26, fulfilment: 336 }, netSales: 19147.74, saleStatus: 'Delivered', fulfilmentLocationId: 'loc-dbn-hub' },
    { id: 'ord-seed-3', orderId: 'ORD-88103', orderDate: '2026-12-02', channelId: 'ch-own', productId: '00715-BIN', qty: 22, grossSales: 18678, fees: { commission: 0, fulfilment: 1430, gateway: 541.66 }, netSales: 16706.34, saleStatus: 'Shipped', fulfilmentLocationId: 'loc-jhb-wh' },
    { id: 'ord-seed-4', orderId: 'ORD-88104', orderDate: '2026-12-02', channelId: 'ch-mkt-a', productId: '00842-TST', qty: 44, grossSales: 26356, fees: { commission: 3162.72, fulfilment: 1540 }, netSales: 21653.28, saleStatus: 'Delivered', fulfilmentLocationId: 'loc-cpt-dc' },
    { id: 'ord-seed-5', orderId: 'ORD-88105', orderDate: '2026-12-03', channelId: 'ch-intl', productId: '00520-EXT', qty: 85, grossSales: 22525, fees: { commission: 1126.25, fulfilment: 1530 }, netSales: 19868.75, saleStatus: 'Delivered', fulfilmentLocationId: 'loc-jhb-wh' },
    { id: 'ord-seed-6', orderId: 'ORD-88106', orderDate: '2026-12-03', channelId: 'ch-mkt-a', productId: '00841-KTL', qty: 3, grossSales: 2097, fees: { commission: 251.64, fulfilment: 105 }, netSales: 1740.36, saleStatus: 'Cancelled', fulfilmentLocationId: 'loc-jhb-dc' },
    { id: 'ord-seed-7', orderId: 'ORD-88107', orderDate: '2026-12-04', channelId: 'ch-mkt-b', productId: '00715-BIN', qty: 19, grossSales: 16131, fees: { commission: 2338.99, fulfilment: 532 }, netSales: 13260.01, saleStatus: 'Delivered', fulfilmentLocationId: 'loc-dbn-hub' },
    { id: 'ord-seed-8', orderId: 'ORD-88108', orderDate: '2026-12-04', channelId: 'ch-own', productId: '00841-KTL', qty: 28, grossSales: 19572, fees: { commission: 0, fulfilment: 1820, gateway: 567.59 }, netSales: 17184.41, saleStatus: 'Delivered', fulfilmentLocationId: 'loc-jhb-wh' },
  ];

  const returns = [
    { rrn: 'RRN-20411', orderId: 'ORD-88012', requestDate: '2026-11-28', productId: '00841-KTL', channelId: 'ch-mkt-a', reason: 'Damaged in transit', status: 'Accepted', qtyRequested: 2, qtyAccepted: 2 },
    { rrn: 'RRN-20418', orderId: 'ORD-88045', requestDate: '2026-12-02', productId: '00910-HTR', channelId: 'ch-mkt-b', reason: 'Customer changed mind', status: 'Accepted', qtyRequested: 1, qtyAccepted: 1 },
    { rrn: 'RRN-20425', orderId: 'ORD-88071', requestDate: '2026-12-03', productId: '00915-AFY', channelId: 'ch-mkt-a', reason: 'Defective heating element', status: 'Investigating', qtyRequested: 3, qtyAccepted: 2 },
  ];

  const budgets: WorkspaceState['budgets'] = [
    { id: 'bdg-q1-mkta', ownerOrUnit: 'Marketplace Ops', channelId: 'ch-mkt-a', fiscalYear: 2027, quarter: 'Q1', targetRevenue: 6200000, targetProfit: 1488000, gpPct: 24.0 },
    { id: 'bdg-q1-mktb', ownerOrUnit: 'Retail Online', channelId: 'ch-mkt-b', fiscalYear: 2027, quarter: 'Q1', targetRevenue: 1020000, targetProfit: 224400, gpPct: 22.0 },
    { id: 'bdg-q1-own', ownerOrUnit: 'Direct Digital', channelId: 'ch-own', fiscalYear: 2027, quarter: 'Q1', targetRevenue: 650000, targetProfit: 208000, gpPct: 32.0 },
    { id: 'bdg-q1-intl', ownerOrUnit: 'Export Desk', channelId: 'ch-intl', fiscalYear: 2027, quarter: 'Q1', targetRevenue: 490000, targetProfit: 112700, gpPct: 23.0 },
    { id: 'bdg-q2-mkta', ownerOrUnit: 'Marketplace Ops', channelId: 'ch-mkt-a', fiscalYear: 2027, quarter: 'Q2', targetRevenue: 7100000, targetProfit: 1704000, gpPct: 24.0 },
    { id: 'bdg-q2-mktb', ownerOrUnit: 'Retail Online', channelId: 'ch-mkt-b', fiscalYear: 2027, quarter: 'Q2', targetRevenue: 1180000, targetProfit: 259600, gpPct: 22.0 },
    { id: 'bdg-q2-own', ownerOrUnit: 'Direct Digital', channelId: 'ch-own', fiscalYear: 2027, quarter: 'Q2', targetRevenue: 760000, targetProfit: 243200, gpPct: 32.0 },
    { id: 'bdg-q2-intl', ownerOrUnit: 'Export Desk', channelId: 'ch-intl', fiscalYear: 2027, quarter: 'Q2', targetRevenue: 540000, targetProfit: 124200, gpPct: 23.0 },
  ];

  const sourceFreshness: WorkspaceState['sourceFreshness'] = [
    { sourceKey: 'SOH', label: 'Own Warehouse SOH', lastUpdated: '2026-12-04T06:30:00+02:00', rowCount: products.length },
    { sourceKey: 'Replen', label: 'Channel Replen Sheet', lastUpdated: '2026-12-04T07:05:00+02:00', rowCount: products.length * 3 },
    { sourceKey: 'Retail_SOH', label: 'Retail SOH Report', lastUpdated: '2026-12-01T09:15:00+02:00', rowCount: products.length }, // intentionally >2 days old to show stale warning
    { sourceKey: 'Offers', label: 'Channel Offers Export', lastUpdated: '2026-12-03T16:40:00+02:00', rowCount: listings.length },
    { sourceKey: 'Sales_History', label: 'Monthly Sales Matrix', lastUpdated: '2026-12-04T05:00:00+02:00', rowCount: monthlySales.length },
  ];

  const savedViews: WorkspaceState['savedViews'] = [
    {
      id: 'view-urgent',
      name: 'Urgent Replenish (<30d)',
      search: '',
      brandId: 'ALL',
      categoryId: 'ALL',
      dcId: 'ALL',
      statusFilter: 'ALL',
      activeOnly: true,
      lowStockOnly: true,
      partialOnly: false,
      viewMode: 'action',
    },
    {
      id: 'view-partial',
      name: 'Short Warehouse Stock (Partial)',
      search: '',
      brandId: 'ALL',
      categoryId: 'ALL',
      dcId: 'ALL',
      statusFilter: 'ALL',
      activeOnly: true,
      lowStockOnly: false,
      partialOnly: true,
      viewMode: 'action',
    },
    {
      id: 'view-talm-full',
      name: 'TALM Replen Full Matrix',
      search: '',
      brandId: 'ALL',
      categoryId: 'ALL',
      dcId: 'ALL',
      statusFilter: 'ALL',
      activeOnly: false,
      lowStockOnly: false,
      partialOnly: false,
      viewMode: 'talm_grid',
    },
  ];

  const importTemplates: WorkspaceState['importTemplates'] = [
    {
      id: 'tpl-mkt-sales',
      name: 'Marketplace Sales & Settlement Export',
      sourceType: 'marketplace_sales',
      channelId: 'ch-mkt-a',
      headerRow: 2,
      skipDescriptionRows: 0,
      columnMapping: {
        orderDate: 'Order Date',
        saleStatus: 'Order Status',
        orderId: 'Order ID',
        productTitle: 'Product Title',
        channelSku: 'Channel SKU',
        externalId: 'TSIN',
        brandName: 'Brand',
        barcode: 'Barcode',
        qty: 'Qty',
        grossSales: 'Gross Sales',
        commissionFee: 'Commission',
        fulfilmentFee: 'Fulfilment Fee',
        stockOnHand: 'Stock On Hand',
      },
      notes: 'Starter template for marketplace order/sales CSV & XLSX exports.',
    },
    {
      id: 'tpl-soh-refresh',
      name: 'ERP Warehouse & DC Stock Refresh',
      sourceType: 'erp_stock',
      channelId: 'ch-mkt-a',
      headerRow: 1,
      skipDescriptionRows: 0,
      columnMapping: {
        channelSku: 'STD CODE',
        stockOnHand: 'On Hand',
      },
      notes: 'Refreshes own warehouse SOH or DC stock levels and triggers live cover recompute.',
    },
  ];

  const importRuns: WorkspaceState['importRuns'] = [
    {
      id: 'run-seed-1',
      templateId: 'tpl-mkt-sales',
      type: 'marketplace_sales',
      filename: 'nov_2026_marketplace_settlement.xlsx',
      rowsRead: 428,
      rowsOk: 424,
      rowsRejected: 4,
      errors: [
        { row: 19, column: 'Brand', code: 'UNKNOWN_BRAND', message: 'Unknown brand "Savanna Cookware" queued for approval/merge' },
        { row: 88, column: 'Commission', code: 'NA_VALUE', message: 'Converted #N/A in "Commission" to null' },
      ],
      dryRun: false,
      createdAt: '2026-12-01T08:15:00+02:00',
    },
  ];

  return {
    brands,
    categories,
    channels,
    locations,
    attributes,
    settings,
    products,
    bundleComponents,
    listings,
    orders,
    monthlySales,
    stockSnapshots,
    replenishmentStates,
    productNotes: {
      '00915-AFY': 'Supplier air-freight batch ETA Dec 09 — prioritise CPT & DBN allocation.',
    },
    sourceFreshness,
    savedViews,
    previousCriticalProductIds: ['00841-KTL', '00915-AFY', '00522-SRG', '00715-BIN'],
    returns,
    budgets,
    importTemplates,
    importRuns,
    unmatchedChannelIds: [],
  };
}
