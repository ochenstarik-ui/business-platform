# 66 - Competitor Feature Gap Analysis

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Пояснительный материал; обязательств не создаёт.
<!-- normative:end -->

## 1. Introduction
This document conducts a gap analysis against leading solutions (Frontpad, Bitrix24, MoySklad) to identify useful business scenarios that are either missing or under-described in the current Business Platform architecture. The goal is to ensure completeness of the platform's vision without directly copying competitor architectures.

## 2. Gap Analysis & Missing Features

### 2.1. Kitchen Display System (KDS) & Route Dispatching
- **Product Source:** Frontpad
- **Purpose:** Dedicated tablet screens for chefs to track and update order readiness; automated routing of orders to couriers based on geozones.
- **Has analog in Business Platform?** Missing / Under-described (Delivery / POS).
- **Solution for Business Platform:** Create real-time socket-based views (KDS) for production workstations. Implement a dispatch algorithm mapping delivery addresses to zones, automatically assigning couriers.
- **Owner Module:** POS (27-POS.md), Delivery (28-DELIVERY.md), Production (26-PRODUCTION.md).
- **Dependencies:** Realtime Sync Engine, Maps/Routing API.
- **Priority:** MVP (for HoReCa/Food Delivery).

### 2.2. Telephony, PBX & Call Tracking
- **Product Source:** Bitrix24
- **Purpose:** Native integration with SIP/Virtual PBX, call routing, call recording, IVR, and auto-creation of Leads/Contacts from unknown numbers.
- **Has analog in Business Platform?** Partially Covered (Communications).
- **Solution for Business Platform:** Introduce a `Call Activity` entity and Webhook/SIP connector architecture. When a call comes in, the UI pops up a real-time card for the operator, linking to the CRM.
- **Owner Module:** Communications (32-COMMUNICATIONS.md), CRM (22-CRM.md).
- **Dependencies:** Activity Timeline, Realtime Engine, External SIP providers.
- **Priority:** MVP.

### 2.3. Consignment & Commission Trading
- **Product Source:** MoySklad
- **Purpose:** Accepting goods on commission, tracking principal's stock, automatically generating reports and accounts payable upon sale.
- **Has analog in Business Platform?** Missing.
- **Solution for Business Platform:** Add `Inventory Ownership` flags to items. Create a Commission Settlement process that automatically generates financial liabilities to suppliers based on closed sales of commission items.
- **Owner Module:** Inventory (24-INVENTORY.md), Finance (29-FINANCE.md).
- **Dependencies:** Procurement, Core Accounting.
- **Priority:** Later.

### 2.4. Loyalty, Bonuses & Tiers
- **Product Source:** Frontpad / MoySklad / Bitrix24
- **Purpose:** Accruing points, dynamic discounts based on lifetime value (LTV), referral codes, and constraints on point write-offs.
- **Has analog in Business Platform?** Partially Covered.
- **Solution for Business Platform:** Centralized `Loyalty Engine` module. Defines Rules (e.g., "3% cashback on order"). Adds `Bonus Account` to Customer. Checkout API must validate point usage against rules.
- **Owner Module:** Marketing (31-MARKETING.md), Commerce (21-COMMERCE.md).
- **Dependencies:** Customer Entity, Finance.
- **Priority:** MVP.

### 2.5. Subscriptions & Recurring Billing
- **Product Source:** Bitrix24
- **Purpose:** Selling services with regular billing cycles, SLA tracking, automatic invoice generation, and auto-charging saved cards.
- **Has analog in Business Platform?** Missing.
- **Solution for Business Platform:** Introduce a `Subscription` entity that links to a Deal/Customer and uses the Background Jobs (cron) to generate periodic Invoices and trigger payment gateway token charges.
- **Owner Module:** CRM / Finance.
- **Dependencies:** Payment Gateways, Background Jobs (38-BACKGROUND-JOBS.md).
- **Priority:** Later.

### 2.6. Time & Attendance / Shift Management
- **Product Source:** Bitrix24
- **Purpose:** Employee clock-in/out, absence charts, IP-based restriction, shift planning.
- **Has analog in Business Platform?** Missing.
- **Solution for Business Platform:** Implement a `Timesheet` and `Shift` entity. The UI allows "Start working day". This links directly with POS (cashier shift) and Delivery (courier shift).
- **Owner Module:** HR / POS.
- **Dependencies:** Users, Identity, POS.
- **Priority:** Later.

### 2.7. Dynamic Bundles (Kits) & Disassembly
- **Product Source:** MoySklad
- **Purpose:** Selling a bundle deducts its raw components instantly; or unboxing a pallet adds individual units to stock.
- **Has analog in Business Platform?** Partially Covered.
- **Solution for Business Platform:** Support `Kit` item types. The inventory transaction engine dynamically explodes the Bill of Materials (BOM) during the write-off without requiring a formal "Production Order".
- **Owner Module:** Inventory (24-INVENTORY.md).
- **Dependencies:** Catalog/Products.
- **Priority:** MVP.
