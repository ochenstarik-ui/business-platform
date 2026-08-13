# 67 - Business Messenger Architecture

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Overview
The Business Messenger is a core, real-time communication spine of the Business Platform. It acts not just as a typical corporate chat, but as the unified collaboration layer deeply integrated with all business objects. 

## 2. Capabilities
* **Chat Types:** Personal (1-on-1), Group, Public Channels, Private Channels, Department Chats, Project/Task Chats.
* **Features:** Threads, replies, forwards, reactions, mentions (@user, @group, @entity), pinned messages, favorites, full-text search.
* **Media & Assets:** Files, images, voice messages.
* **State Management:** Delivery/Read statuses, Online/Offline presence, typing indicators.
* **Policy:** Edit/Delete constraints based on tenant policies and user permissions.
* **History & Retention:** Infinite scrolling, local caching, configurable retention policies.
* **Audio/Video:** 1-on-1 calls, group video conferences, screen sharing, meeting rooms.

## 3. Entity Discussions vs. Messenger vs. Activity Timeline
A common architectural flaw in enterprise systems is having separate, incompatible engines for "Chat", "Comments", and "Timeline". Business Platform unifies these concepts.

### 3.1. Unified Chat Room Concept
Every discussion is a `ChatRoom`.
* **Standard Chat:** A `ChatRoom` without an entity link.
* **Entity Discussion:** A `ChatRoom` explicitly linked to a business entity (e.g., `Deal_123`). The "Comments" block on a Deal card is just an embedded UI view of this `ChatRoom`.

### 3.2. Activity Timeline Integration
The **Activity Timeline** on a CRM entity is a chronological amalgamation of:
1. **System Events:** (e.g., "Stage changed from New to In Progress") powered by the Event Engine.
2. **Messages/Comments:** Fed directly from the `ChatRoom` associated with that entity.
Users can reply directly in the Timeline, which posts a message to the underlying Entity ChatRoom. 

## 4. Deep Linking & Business Object Integration
Messages are structured data, allowing actions:
* **Create from Message:** A UI action on any message to "Create Task", "Create Lead", "Create Order". The message content and attachments become the description/files of the new entity. A reference to the origin message is stored.
* **Entity Mentions:** Typing `@Deal#105` creates a rich widget in the chat.
* **Automations:** The Automation Engine can listen to `MessageCreated` events in specific rooms to trigger workflows (e.g., if a client replies in a connected WhatsApp channel, change Lead status to "Client Responded").
* **Message Attachments:** Messages can hold polymorphic references (`entity_type`, `entity_id`) linking them to Invoices, Quotes, or Documents.

## 5. Core Data Model

* `chat_rooms`: `id`, `type` (personal, group, channel, entity), `entity_type`, `entity_id`, `name`, `metadata`, `created_at`.
* `chat_participants`: `room_id`, `user_id`, `role`, `joined_at`, `last_read_message_id`.
* `chat_messages`: `id`, `room_id`, `author_id`, `type` (text, system, file, voice), `content`, `parent_message_id` (for threads), `created_at`, `updated_at`, `deleted_at`.
* `chat_reactions`: `message_id`, `user_id`, `emoji`.
* `chat_attachments`: Links to the centralized File/Media storage.

## 6. Real-time Architecture
* **WebSockets:** Main transport layer for real-time events (`message.created`, `user.typing`, `message.read`).
* **Pub/Sub Broker:** Redis Pub/Sub is used to scale WebSocket nodes horizontally. When a message is saved to the DB, an event is published to Redis, which pushes it to the specific WebSocket nodes hosting connected participants.
* **Push Notifications:** For offline/mobile users, the system uses Firebase Cloud Messaging (FCM) / Apple Push Notification Service (APNs), falling back to Email based on notification preferences.
* **Fallbacks:** Long-polling for environments where WebSockets are blocked.

## 7. Audio / Video Architecture
To ensure future readiness for internal communications and external client meetings:
* **Signaling Server:** WebSockets used to exchange WebRTC SDP offers/answers and ICE candidates.
* **P2P (1-on-1):** Direct WebRTC connections for low-latency personal calls.
* **SFU (Selective Forwarding Unit):** For group calls/meeting rooms (3+ participants), the platform utilizes an SFU (e.g., mediasoup or Janus). The SFU receives one stream per participant and routes it to others, heavily reducing client-side bandwidth compared to full mesh.
* **TURN/STUN Servers:** Deployed for NAT traversal to guarantee connection reliability.
* **Recording:** Optional server-side recording module that joins the SFU room as a dummy client, muxes streams, and saves the output to the `Files & Media` module.
