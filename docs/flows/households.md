# Households flow (PLANNED)

**Planned (#59, February 2027).** Nothing here is built yet. This is the approved design: how a Household is created, how Users join it with a Join Link, how they leave or are removed, and how a Pantry or Shopping List is shared and unshared. Covers `households`, `household_members`, `household_join_links`, `pantries` and `shopping_list_containers`. Decision record: ADR-0041. Domain terms are in `CONTEXT.md` (Household, Household Owner, Household Member, Join Link, Shared Pantry, Shared Shopping List).

Last verified: 2026-12-08, design only (no code yet).

## Create a Household and rename it

```mermaid
flowchart TD
    Start(["Signed-in User chooses Create household"]) --> Limit{"Already in 5 Households?"}
    Limit -->|"Yes"| Block["Refused: limit of 5 Households"]
    Limit -->|"No"| Name{"Name valid (1 to 40 characters)?"}
    Name -->|"No"| E400["400, the dialog shows the error"]
    Name -->|"Yes"| Create["Insert households row (owner = User)<br/>and household_members row (User)"]
    Create --> Owner(["User is Household Owner and sole member"])
    Owner --> Rename{"Who renames?"}
    Rename -->|"Owner"| Upd["Update households.name"]
    Rename -->|"Other member"| E403["403, only the Owner can rename"]
```

## Join Link: create, share, open, confirm

```mermaid
flowchart TD
    Make(["Any Household Member creates a Join Link"]) --> Full{"Household already has 6 members?"}
    Full -->|"Yes"| NoMake["Refused: Household is full"]
    Full -->|"No"| Row["Insert household_join_links:<br/>hashed token, expires in 7 days.<br/>No email is sent"]
    Row --> Share["Member shares the link any way they like"]
    Share --> Open(["Someone opens /api/households/join/token"])
    Open --> Signed{"Signed in?"}
    Signed -->|"No"| Login["Sign in, then come back to the link"]
    Login --> Access
    Signed -->|"Yes"| Access{"Invited User with access (ADR-0032)?"}
    Access -->|"Waitlisted"| Wait["Waitlist page: the link never grants access to Forkful"]
    Access -->|"Yes"| Valid{"Link valid?"}
    Valid -->|"Expired, used or cancelled"| Dead["Dead-link page, nothing happens"]
    Valid -->|"Yes"| Mem{"Already a member?"}
    Mem -->|"Yes"| Already["Already a member page, link is not used"]
    Mem -->|"No"| Lim{"User in 5 Households,<br/>or Household at 6 members?"}
    Lim -->|"Yes"| Over["Refused: limit reached, link is not used"]
    Lim -->|"No"| Confirm["Confirm screen: Join this household?"]
    Confirm -->|"Cancel"| Stay["Nothing changes"]
    Confirm -->|"Confirm"| Join["Insert household_members row,<br/>set used_at and used_by_user_id"]
    Join --> Done(["User is a Household Member<br/>and can see its Shared Pantry and Shopping List"])
```

## Leave or remove a member

```mermaid
flowchart TD
    Start(["Member leaves, or the Owner removes a member"]) --> Del["Delete household_members row:<br/>access to shared items ends on the next request"]
    Del --> Last{"Was it the last member?"}
    Last -->|"Yes"| End["Delete the Household.<br/>Its shared Pantry and Shopping List become<br/>private to that last member"]
    Last -->|"No"| Own{"Was the leaving member the Owner?"}
    Own -->|"Yes"| Hand["Ownership passes to the longest-standing<br/>remaining member (households.owner_user_id)"]
    Own -->|"No"| Keep["Owner unchanged"]
    Hand --> Items["Items the member added stay in the shared lists,<br/>Added By is kept (cleared only if the account is deleted)"]
    Keep --> Items
    Items -.->|"Owner can also hand ownership to another member at any time"| Hand
```

## Share and unshare a Pantry or Shopping List

```mermaid
flowchart TD
    Share(["Member chooses Share with household on a private Pantry or Shopping List"]) --> Has{"Household already has a shared one of that kind?"}
    Has -->|"Yes"| Refuse["Refused: at most one Shared Pantry and one Shared Shopping List"]
    Has -->|"No"| Move["Set household_id, clear owner_user_id,<br/>set shared_by_user_id = the member"]
    Move --> Shared(["Shared: belongs to the Household, stays when the member leaves"])
    Shared --> Off{"Who turns sharing off?"}
    Off -->|"Other member"| E403["403, only the Owner can turn sharing off"]
    Off -->|"Owner"| By{"Is shared_by_user_id still a member?"}
    By -->|"Yes"| ToBy["Returns as a private Pantry or List<br/>owned by the member who shared it"]
    By -->|"No (they left)"| ToOwner["Returns as a private Pantry or List<br/>owned by the Owner"]
```
