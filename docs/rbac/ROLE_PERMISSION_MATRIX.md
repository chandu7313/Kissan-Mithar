# Role → Permission Matrix

> **Generated** from `shared/rbac/catalog.ts` by `scripts/generate-rbac-matrix.ts`. Do not edit by hand.
> These are the **default** grants. The Founder can adjust non-founder roles at runtime
> (Users, Roles & Access → Permission Matrix); runtime overrides live in `rbac_role_permissions`.

## Roles

| Code | Role key | Name | Account table | Landing workspace | # perms |
|---|---|---|---|---|---|
| FDR | `SUPER_ADMIN` | Founder / Super Admin | `admins` | `dashboard` | 100 |
| SYS | `SYSTEM_ADMIN` | System Admin | `admins` | `system` | 14 |
| OPS | `OPERATIONS_MANAGER` | Operations Manager | `admins` | `services` | 52 |
| AGR | `AGRONOMY_EXPERT` | Agriculture Expert | `experts` | `consultations` | 21 |
| PRC | `PROCUREMENT_MANAGER` | Procurement Manager | `admins` | `agri-bazaar` | 26 |
| SUP | `FARMER_SUPPORT` | Farmer Support | `admins` | `farmers` | 23 |
| FLD | `FIELD_COORDINATOR` | Field Services Manager | `admins` | `labour` | 18 |
| FIN | `FINANCE_COMPLIANCE` | Finance & Compliance | `admins` | `finance` | 16 |
| MKT | `MARKETING_MANAGER` | Marketing & Communications | `admins` | `notifications` | 7 |
| BA | `BUSINESS_ANALYST` | Business Analyst | `admins` | `reports` | 21 |

Legend: ✓ granted · — denied · 🔒 founder-only (never delegable) · ⚠ sensitive data

## Permissions by module

| Permission | FDR | SYS | OPS | AGR | PRC | SUP | FLD | FIN | MKT | BA |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Dashboard** | | | | | | | | | | |
| `dashboard.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Districts** | | | | | | | | | | |
| `districts.view` | ✓ | — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| `districts.manage` 🔒 | ✓ | — | — | — | — | — | — | — | — | — |
| **Farmers** | | | | | | | | | | |
| `farmers.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | — | ✓ |
| `farmers.create` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| `farmers.edit` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| `farmers.delete` | ✓ | — | — | — | — | — | — | — | — | — |
| `farmers.export` | ✓ | — | ✓ | — | — | — | — | — | — | — |
| **Service Requests** | | | | | | | | | | |
| `service_requests.view` | ✓ | — | ✓ | ✓ | — | ✓ | ✓ | — | — | ✓ |
| `service_requests.create` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| `service_requests.edit` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| `service_requests.assign` | ✓ | — | ✓ | — | — | — | — | — | — | — |
| `service_requests.update_status` | ✓ | — | ✓ | ✓ | — | — | — | — | — | — |
| `service_requests.delete` | ✓ | — | — | — | — | — | — | — | — | — |
| **Agriculture** | | | | | | | | | | |
| `agriculture.view` | ✓ | — | ✓ | ✓ | — | — | — | — | — | ✓ |
| `agriculture.create` | ✓ | — | — | ✓ | — | — | — | — | — | — |
| `agriculture.edit` | ✓ | — | — | ✓ | — | — | — | — | — | — |
| `agriculture.approve` | ✓ | — | — | ✓ | — | — | — | — | — | — |
| **Expert Consultations** | | | | | | | | | | |
| `consultations.view` | ✓ | — | ✓ | ✓ | — | ✓ | — | — | — | ✓ |
| `consultations.create` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| `consultations.edit` | ✓ | — | ✓ | ✓ | — | — | — | — | — | — |
| `consultations.assign` | ✓ | — | ✓ | — | — | — | — | — | — | — |
| **Experts Directory** | | | | | | | | | | |
| `experts.view` | ✓ | ✓ | ✓ | ✓ | — | — | — | — | — | — |
| `experts.create` | ✓ | — | — | — | — | — | — | — | — | — |
| `experts.edit` | ✓ | — | — | — | — | — | — | — | — | — |
| **KM 360** | | | | | | | | | | |
| `km360.view` | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | — | — | ✓ |
| `km360.conversations.view` | ✓ | — | — | ✓ | — | ✓ | — | — | — | — |
| `km360.recommendations.review` | ✓ | — | — | ✓ | — | — | — | — | — | — |
| `km360.knowledge.manage` | ✓ | — | — | — | — | — | — | — | — | — |
| `km360.configuration.manage` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| **Voice Guide** | | | | | | | | | | |
| `voice.review` | ✓ | — | — | — | — | — | — | — | — | — |
| **Agri Bazaar** | | | | | | | | | | |
| `agri_bazaar.view` | ✓ | — | ✓ | — | ✓ | ✓ | — | — | — | ✓ |
| `agri_bazaar.create` | ✓ | — | — | — | ✓ | — | — | — | — | — |
| `agri_bazaar.edit` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| `agri_bazaar.delete` | ✓ | — | — | — | ✓ | — | — | — | — | — |
| `agri_bazaar.approve` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| **Procurement** | | | | | | | | | | |
| `procurement.view` | ✓ | — | ✓ | — | ✓ | ✓ | — | — | — | ✓ |
| `procurement.create` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| `procurement.edit` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| `procurement.assign` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| `procurement.approve` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| **Product Catalogue** | | | | | | | | | | |
| `products.view` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| `products.create` | ✓ | — | — | — | ✓ | — | — | — | — | — |
| `products.edit` | ✓ | — | — | — | ✓ | — | — | — | — | — |
| `products.delete` | ✓ | — | — | — | — | — | — | — | — | — |
| **Orders** | | | | | | | | | | |
| `orders.view` | ✓ | — | ✓ | — | ✓ | — | — | ✓ | — | ✓ |
| `orders.edit` | ✓ | — | — | — | ✓ | — | — | — | — | — |
| `orders.export` | ✓ | — | — | — | ✓ | — | — | ✓ | — | — |
| **Pricing** | | | | | | | | | | |
| `pricing.view` | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| `pricing.edit` | ✓ | — | — | — | ✓ | — | — | — | — | — |
| **Field Services** | | | | | | | | | | |
| `field_services.view` | ✓ | — | ✓ | — | — | ✓ | ✓ | — | — | ✓ |
| `field_services.create` | ✓ | — | ✓ | — | — | ✓ | ✓ | — | — | — |
| `field_services.edit` | ✓ | — | ✓ | — | — | — | ✓ | — | — | — |
| `field_services.assign` | ✓ | — | ✓ | — | — | — | ✓ | — | — | — |
| `field_services.update_status` | ✓ | — | ✓ | — | — | — | ✓ | — | — | — |
| `field_services.delete` | ✓ | — | — | — | — | — | — | — | — | — |
| **Field Visits** | | | | | | | | | | |
| `field_visits.view` | ✓ | — | ✓ | ✓ | — | ✓ | ✓ | — | — | ✓ |
| `field_visits.create` | ✓ | — | ✓ | ✓ | — | — | ✓ | — | — | — |
| `field_visits.edit` | ✓ | — | ✓ | ✓ | — | — | ✓ | — | — | — |
| `field_visits.assign` | ✓ | — | ✓ | — | — | — | ✓ | — | — | — |
| **Farmer Support** | | | | | | | | | | |
| `support.view` | ✓ | — | ✓ | — | — | ✓ | — | — | — | ✓ |
| `support.create` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| `support.edit` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| `support.assign` | ✓ | — | ✓ | — | — | ✓ | — | — | — | — |
| **Partnerships** | | | | | | | | | | |
| `collaborations.view` | ✓ | — | ✓ | — | — | — | — | — | — | ✓ |
| `collaborations.edit` | ✓ | — | ✓ | — | — | — | — | — | — | — |
| `collaborations.assign` | ✓ | — | ✓ | — | — | — | — | — | — | — |
| `collaborations.approve` | ✓ | — | ✓ | — | — | — | — | — | — | — |
| `collaborations.export` | ✓ | — | — | — | — | — | — | — | — | ✓ |
| **Finance & Compliance** | | | | | | | | | | |
| `finance.view` | ✓ | — | — | — | — | — | — | ✓ | — | — |
| `finance.create` | ✓ | — | — | — | — | — | — | ✓ | — | — |
| `finance.edit` | ✓ | — | — | — | — | — | — | ✓ | — | — |
| `finance.approve` | ✓ | — | — | — | — | — | — | ✓ | — | — |
| `finance.export` | ✓ | — | — | — | — | — | — | ✓ | — | — |
| **Marketing** | | | | | | | | | | |
| `marketing.view` | ✓ | — | — | — | — | — | — | — | ✓ | — |
| `marketing.create` | ✓ | — | — | — | — | — | — | — | ✓ | — |
| `marketing.edit` | ✓ | — | — | — | — | — | — | — | ✓ | — |
| `marketing.publish` | ✓ | — | — | — | — | — | — | — | ✓ | — |
| **Notifications** | | | | | | | | | | |
| `notifications.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Analytics** | | | | | | | | | | |
| `analytics.view` | ✓ | — | ✓ | — | ✓ | — | ✓ | ✓ | ✓ | ✓ |
| `analytics.export` | ✓ | — | — | — | — | — | — | ✓ | — | ✓ |
| `analytics.financial.view` ⚠ | ✓ | — | — | — | — | — | — | ✓ | — | ✓ |
| **Reports** | | | | | | | | | | |
| `reports.view` | ✓ | — | ✓ | — | ✓ | — | ✓ | ✓ | — | ✓ |
| `reports.export` | ✓ | — | ✓ | — | ✓ | — | — | ✓ | — | ✓ |
| **Personal Data** | | | | | | | | | | |
| `pii.contact.view` ⚠ | ✓ | — | ✓ | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `pii.location.view` ⚠ | ✓ | — | ✓ | ✓ | — | — | ✓ | — | — | — |
| `pii.financial.view` ⚠ | ✓ | — | — | — | — | — | — | ✓ | — | — |
| **Users** | | | | | | | | | | |
| `users.view` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `users.create` | ✓ | — | — | — | — | — | — | — | — | — |
| `users.edit` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `users.disable` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `users.assign_role` 🔒 | ✓ | — | — | — | — | — | — | — | — | — |
| **Roles** | | | | | | | | | | |
| `roles.view` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `roles.manage` 🔒 | ✓ | — | — | — | — | — | — | — | — | — |
| **Permissions** | | | | | | | | | | |
| `permissions.manage` 🔒 | ✓ | — | — | — | — | — | — | — | — | — |
| **Audit Logs** | | | | | | | | | | |
| `audit_logs.view` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| **System** | | | | | | | | | | |
| `system.health.view` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `system.settings` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| **Integrations** | | | | | | | | | | |
| `integrations.manage` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| **Business Configuration** | | | | | | | | | | |
| `business_config.manage` 🔒 | ✓ | — | — | — | — | — | — | — | — | — |

## Portal navigation per role (generated)

| Role | Sidebar workspaces |
|---|---|
| Founder / Super Admin | Dashboard, Farmers, Farm Records, District Operations, Services Desk, Orchard Surveys, Expert Consultations, Farm Labour, Farm Machinery, Agri Bazaar & Procurement, Partnerships, Finance & Compliance, Marketing & Broadcast, Analytics & Reports, Experts Directory, Districts & Rollout, Users, Roles & Access, Admin Accounts, Voice Clips, System & Audits |
| System Admin | Dashboard, Farmers, Farm Records, District Operations, Experts Directory, Users, Roles & Access, System & Audits |
| Operations Manager | Dashboard, Farmers, Farm Records, District Operations, Services Desk, Orchard Surveys, Expert Consultations, Farm Labour, Farm Machinery, Agri Bazaar & Procurement, Partnerships, Analytics & Reports, Experts Directory, Districts & Rollout |
| Agriculture Expert | Dashboard, Farmers, Farm Records, District Operations, Services Desk, Orchard Surveys, Expert Consultations, Experts Directory, Districts & Rollout |
| Procurement Manager | Dashboard, Farmers, Farm Records, District Operations, Agri Bazaar & Procurement, Analytics & Reports, Districts & Rollout |
| Farmer Support | Dashboard, Farmers, Farm Records, District Operations, Services Desk, Expert Consultations, Farm Labour, Farm Machinery, Agri Bazaar & Procurement, Districts & Rollout |
| Field Services Manager | Dashboard, Farmers, Farm Records, District Operations, Services Desk, Farm Labour, Farm Machinery, Analytics & Reports, Districts & Rollout |
| Finance & Compliance | Dashboard, Finance & Compliance, Analytics & Reports, Districts & Rollout |
| Marketing & Communications | Dashboard, Marketing & Broadcast, Analytics & Reports |
| Business Analyst | Dashboard, Farmers, Farm Records, District Operations, Services Desk, Orchard Surveys, Expert Consultations, Farm Labour, Farm Machinery, Agri Bazaar & Procurement, Partnerships, Analytics & Reports, Districts & Rollout |

## Record-level data scopes

| Role | Module | Scope |
|---|---|---|
| AGRONOMY_EXPERT | agriculture | `assigned` — only records assigned to the user, or unassigned |
| AGRONOMY_EXPERT | service_requests | `assigned` — only records assigned to the user, or unassigned |
| AGRONOMY_EXPERT | consultations | `assigned` — only records assigned to the user, or unassigned |
| AGRONOMY_EXPERT | field_visits | `assigned` — only records assigned to the user, or unassigned |

All other role/module combinations use scope `all` (still subject to permissions).

## Field-level protection (applied by the gateway to every staff JSON response)

| Policy | Unlocked by | Without permission | Fields |
|---|---|---|---|
| contact | `pii.contact.view` | masked (e.g. `••••••5678`) | `phoneNumber`, `mobileNumber`, `phone`, `mobile`, `contactNumber`, `contactPhone`, `alternatePhone`, `whatsappNumber`, `buyerPhone`, `sellerPhone`, `email`, `contactEmail`, `buyerEmail`, `sellerEmail` |
| location | `pii.location.view` | removed | `latitude`, `longitude`, `lat`, `lng`, `lon`, `accuracy`, `address`, `fullAddress`, `streetAddress`, `shippingAddress`, `deliveryAddress`, `boundary`, `boundaryPoints`, `gpsBoundary`, `farmLocationGps`, `coordinates` |
| financial | `pii.financial.view` | removed | `bankAccount`, `bankAccountNumber`, `accountNumber`, `ifsc`, `ifscCode`, `upiId`, `upi`, `panNumber`, `aadhaar`, `aadhaarNumber`, `cardNumber`, `paymentCredentials`, `rawResponse`, `passwordHash` |
