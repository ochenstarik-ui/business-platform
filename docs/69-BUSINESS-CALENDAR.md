# Business Calendar Architecture

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Overview
The Business Calendar is a universal, platform-wide service designed to manage time, events, meetings, and resource availability. It acts as a unified hub that seamlessly integrates with all business modules (CRM, Project Management, HR, Procurement) and synchronizes with external calendar providers.

## 2. Core Entities & Data Model

### 2.1 Calendar
- **Types**: Personal, Team, Company, Project, Shared, Resource (Rooms, Equipment).
- **Attributes**: ID, Name, OwnerID, Type, Timezone, WorkingHours, ACL (View/Edit/Manage permissions).
- **Working Hours & Availability**: Defines standard working hours and days. Supports overrides for holidays and exceptions.

### 2.2 Event / Meeting
- **Attributes**: ID, Title, Description, StartTime, EndTime, IsAllDay, Timezone, Status (Tentative, Confirmed, Cancelled).
- **Recurring Rules (RRULE)**: Adheres to standard iCalendar RRULE for repeating events (daily, weekly, specific days). Exdates and exceptions are tracked.
- **Participants**: Links to Employees, Contacts, Customers. Includes RSVP status (Accepted, Declined, Tentative, Needs Action).
- **Resources**: Links to physical rooms or equipment required for the event. Conflict detection prevents double-booking.

### 2.3 Reminders
- **Types**: Email, Push Notification, In-App Alert, SMS.
- **Triggers**: Relative (e.g., 15 minutes before) or absolute time.

## 3. Integration with Business Objects
A core tenet of the Business Platform is avoiding data duplication. Events are intrinsically linked to business entities via a Polymorphic Association or Linking Table.

- **Entity Linking**: An event can reference `TargetEntityType` (e.g., "Deal", "Project") and `TargetEntityID`.
- **CRM Integration**: A meeting created within a Deal automatically appears in the participant's calendar. It is a single source of truth. Updates to the event reflect instantly on the Deal's activity timeline.
- **Supported Entities**: Customer, Contact, Deal, Task, Project, Delivery, Purchase, Employee.

## 4. External Calendar Connectors
The Calendar Sync Engine manages integration with third-party providers: Google Calendar, Yandex Calendar, CalDAV, and Microsoft Calendar.

### 4.1 Sync Engine Architecture
- **Sync Modes**: One-way (Pull or Push), Two-way.
- **Webhooks & Polling**: Uses provider webhooks (e.g., Google Calendar Push Notifications) where available. Fallbacks to periodic polling using Sync Cursors/Tokens.
- **State Management**: Maintains a mapping table: `InternalEventID` <-> `ExternalProviderID` + `ExternalEventID` + `SyncToken`.

### 4.2 Handling Complexities
- **Conflicts**: Implements Last-Write-Wins or prompts the user for manual resolution on conflicting updates.
- **Recurring Events**: Translates between provider-specific recurrences and the internal RRULE engine. Instances of recurring events modified individually are handled as exceptions.
- **Deletions**: Soft deletes locally until successfully synced. Tombstone tracking prevents re-creation of deleted events.
- **Timezones**: Normalizes all times to UTC internally. Timezone attributes are preserved for proper rendering of recurring events across DST changes.
