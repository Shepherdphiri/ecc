-- Ecom Command Centre initial PostgreSQL / Supabase migration
-- Mirrors prisma/schema.prisma with zero hard-coded brands, categories, channels, or warehouses.

CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'ECOM_ADMIN', 'VIEWER');
CREATE TYPE "BrandApprovalStatus" AS ENUM ('APPROVED', 'SUGGESTED', 'MERGED');
CREATE TYPE "ChannelType" AS ENUM ('MARKETPLACE', 'RETAIL', 'OWN_STORE', 'INTERNATIONAL', 'CASH_OTHER');
CREATE TYPE "LocationType" AS ENUM ('OWN_WAREHOUSE', 'CHANNEL_DC', 'FBA_FBM');
CREATE TYPE "AttributeDataType" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'SELECT');

CREATE TABLE "User" (
  "id" TEXT PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" "UserRole" NOT NULL DEFAULT 'VIEWER',
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Brand" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "aliases" TEXT[] NOT NULL DEFAULT '{}',
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "approvalStatus" "BrandApprovalStatus" NOT NULL DEFAULT 'APPROVED',
  "mergedIntoId" TEXT REFERENCES "Brand"("id"),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Category" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "parentId" TEXT REFERENCES "Category"("id"),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("name", "parentId")
);

CREATE TABLE "Channel" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "type" "ChannelType" NOT NULL,
  "idFieldName" TEXT NOT NULL,
  "commissionPct" NUMERIC(6,2) NOT NULL,
  "feeModel" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "activeStatuses" TEXT[] NOT NULL DEFAULT ARRAY['Active', 'Buyable'],
  "exportColumns" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Location" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "type" "LocationType" NOT NULL,
  "parentChannelId" TEXT REFERENCES "Channel"("id"),
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "AppSetting" (
  "id" TEXT PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE DEFAULT 'default',
  "currency" TEXT NOT NULL DEFAULT 'ZAR',
  "timezone" TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
  "fiscalYearStartMonth" INTEGER NOT NULL DEFAULT 8,
  "vatRate" NUMERIC(5,4) NOT NULL DEFAULT 0.15,
  "targetCoverDays" INTEGER NOT NULL DEFAULT 30,
  "replenishTriggerDays" INTEGER NOT NULL DEFAULT 14,
  "hardCoverCapDays" INTEGER NOT NULL DEFAULT 35,
  "salesWindowDays" INTEGER NOT NULL DEFAULT 30,
  "lowCoverAlertDays" INTEGER NOT NULL DEFAULT 7,
  "marginWarningPct" NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  "excludedSaleStatuses" TEXT[] NOT NULL DEFAULT ARRAY['Cancelled', 'Returned', 'Refunded'],
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "AttributeDefinition" (
  "id" TEXT PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  "label" TEXT NOT NULL,
  "dataType" "AttributeDataType" NOT NULL,
  "options" JSONB,
  "categoryId" TEXT,
  "required" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Product" (
  "stdCode" TEXT PRIMARY KEY,
  "title" TEXT NOT NULL,
  "brandId" TEXT NOT NULL REFERENCES "Brand"("id"),
  "categoryId" TEXT NOT NULL REFERENCES "Category"("id"),
  "status" TEXT NOT NULL DEFAULT 'Active',
  "cost" NUMERIC(12,2) NOT NULL,
  "rrpIncVat" NUMERIC(12,2) NOT NULL,
  "packSize" INTEGER NOT NULL DEFAULT 1,
  "barcode" TEXT,
  "attributes" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "ChannelListing" (
  "id" TEXT PRIMARY KEY,
  "productId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "channelId" TEXT NOT NULL REFERENCES "Channel"("id"),
  "channelSku" TEXT NOT NULL,
  "externalId" TEXT,
  "status" TEXT NOT NULL,
  "sellingPrice" NUMERIC(12,2) NOT NULL,
  "rrp" NUMERIC(12,2),
  "leadTimeDays" INTEGER NOT NULL DEFAULT 3,
  "listingQuality" INTEGER,
  "disabledReason" TEXT,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("channelId", "channelSku")
);

CREATE TABLE "SalesOrder" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "orderDate" TIMESTAMPTZ NOT NULL,
  "channelId" TEXT NOT NULL REFERENCES "Channel"("id"),
  "productId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "customer" TEXT,
  "qty" INTEGER NOT NULL,
  "grossSales" NUMERIC(12,2) NOT NULL,
  "promoName" TEXT,
  "fees" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "netSales" NUMERIC(12,2) NOT NULL,
  "saleStatus" TEXT NOT NULL,
  "fulfilmentLocationId" TEXT REFERENCES "Location"("id"),
  "customerLocationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("orderId", "productId", "channelId")
);

CREATE TABLE "MonthlySales" (
  "id" TEXT PRIMARY KEY,
  "productId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "channelId" TEXT NOT NULL REFERENCES "Channel"("id"),
  "month" TEXT NOT NULL,
  "units" INTEGER NOT NULL,
  "revenue" NUMERIC(14,2) NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("productId", "channelId", "month")
);

CREATE TABLE "StockSnapshot" (
  "id" TEXT PRIMARY KEY,
  "productId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "locationId" TEXT NOT NULL REFERENCES "Location"("id"),
  "onHand" INTEGER NOT NULL,
  "committed" INTEGER NOT NULL DEFAULT 0,
  "onOrder" INTEGER NOT NULL DEFAULT 0,
  "inbound" INTEGER NOT NULL DEFAULT 0,
  "snapshotDate" TIMESTAMPTZ NOT NULL,
  UNIQUE ("productId", "locationId", "snapshotDate")
);

CREATE TABLE "Replenishment" (
  "id" TEXT PRIMARY KEY,
  "productId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "locationId" TEXT NOT NULL REFERENCES "Location"("id"),
  "daysCover" NUMERIC(8,2),
  "stockAtLocation" INTEGER NOT NULL,
  "stockOnWay" INTEGER NOT NULL,
  "qtySending" INTEGER NOT NULL DEFAULT 0,
  "blocked" BOOLEAN NOT NULL DEFAULT FALSE,
  "qtyLimit" INTEGER,
  "blockReason" TEXT,
  "runDate" TIMESTAMPTZ NOT NULL,
  "suggestedQty" INTEGER NOT NULL,
  "approvedQty" INTEGER
);

CREATE TABLE "BundleComponent" (
  "id" TEXT PRIMARY KEY,
  "bundleProductId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "componentProductId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "qty" INTEGER NOT NULL,
  UNIQUE ("bundleProductId", "componentProductId")
);

CREATE TABLE "Return" (
  "rrn" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "requestDate" TIMESTAMPTZ NOT NULL,
  "productId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "qtyRequested" INTEGER NOT NULL,
  "qtyAccepted" INTEGER NOT NULL DEFAULT 0,
  "description" TEXT,
  "investigationNote" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Promotion" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "startDate" TIMESTAMPTZ NOT NULL,
  "endDate" TIMESTAMPTZ NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Draft',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "PromotionItem" (
  "id" TEXT PRIMARY KEY,
  "promotionId" TEXT NOT NULL REFERENCES "Promotion"("id") ON DELETE CASCADE,
  "channelProductId" TEXT NOT NULL REFERENCES "ChannelListing"("id"),
  "promoPrice" NUMERIC(12,2) NOT NULL,
  "qty" INTEGER NOT NULL,
  "flags" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "potentialRevenue" NUMERIC(14,2) NOT NULL,
  "validationResult" JSONB NOT NULL
);

CREATE TABLE "PricingScenario" (
  "id" TEXT PRIMARY KEY,
  "productId" TEXT NOT NULL REFERENCES "Product"("stdCode"),
  "channelId" TEXT NOT NULL REFERENCES "Channel"("id"),
  "scenarioName" TEXT NOT NULL,
  "price" NUMERIC(12,2) NOT NULL,
  "vatRate" NUMERIC(5,4) NOT NULL,
  "commissionPct" NUMERIC(6,2) NOT NULL,
  "cost" NUMERIC(12,2) NOT NULL,
  "netMargin" NUMERIC(6,2) NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("productId", "channelId", "scenarioName")
);

CREATE TABLE "Budget" (
  "id" TEXT PRIMARY KEY,
  "ownerOrUnit" TEXT NOT NULL,
  "channelId" TEXT NOT NULL REFERENCES "Channel"("id"),
  "fiscalYear" INTEGER NOT NULL,
  "quarter" TEXT NOT NULL,
  "targetRevenue" NUMERIC(14,2) NOT NULL,
  "targetProfit" NUMERIC(14,2) NOT NULL,
  "gpPct" NUMERIC(6,2) NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("ownerOrUnit", "channelId", "fiscalYear", "quarter")
);

CREATE TABLE "CostPrice" (
  "itemNo" TEXT PRIMARY KEY,
  "description" TEXT NOT NULL,
  "averagePrice" NUMERIC(12,2) NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "ImportTemplate" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "sourceType" TEXT NOT NULL,
  "channelId" TEXT REFERENCES "Channel"("id"),
  "columnMapping" JSONB NOT NULL,
  "headerRow" INTEGER NOT NULL DEFAULT 1,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "ImportRun" (
  "id" TEXT PRIMARY KEY,
  "templateId" TEXT REFERENCES "ImportTemplate"("id"),
  "type" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "rowsRead" INTEGER NOT NULL,
  "rowsOk" INTEGER NOT NULL,
  "rowsRejected" INTEGER NOT NULL,
  "errors" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "dryRun" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
