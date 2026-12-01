# Food hierarchy flow

How the two-level Food hierarchy and Alternative Names are stored and checked, and how Hierarchy Match will decide whether pantry stock meets a recipe Ingredient. Covers `foods` (`parent_food_id`, `is_parent`, `default_child_food_id`) and `food_alternative_names`; domain terms are in `CONTEXT.md`, decisions in ADR-0036 and ADR-0037.

Status: the schema and the write rules ship in #501. Hierarchy Match itself is a later slice (it lands with the stock lookup, #495), so the second diagram describes the intended behavior and no code reads it yet.

Key code: `src/db/schema.ts` (`foods`, `foodAlternativeNames`), `src/lib/foods.ts` (`assertHierarchy`, `FoodHierarchyError`), `src/lib/foodMappers.ts`.

## Writing the hierarchy

```mermaid
flowchart TD
    Edit(["createFood or updateFood sets isParent, parentFoodId or defaultChildFoodId"]) --> P1{"isParent and parentFoodId both set?"}
    P1 -->|"Yes"| Bad["throw FoodHierarchyError, kind invalid"]
    P1 -->|"No"| P2{"parentFoodId set?"}
    P2 -->|"Yes"| P3{"Parent exists, is live and is_parent?<br/>(a Child Food as parent would be a third level)"}
    P3 -->|"No"| Bad
    P3 -->|"Yes"| D1
    P2 -->|"No"| D1{"defaultChildFoodId set?"}
    D1 -->|"Yes"| D2{"This Food is_parent and the default<br/>is one of its own live children?"}
    D2 -->|"No"| Bad
    D2 -->|"Yes"| Db
    D1 -->|"No"| Db["INSERT or UPDATE foods"]
    Db --> C{"Check constraints: parent row has no parent_food_id,<br/>nutrition null only when is_parent"}
    C -->|"Fails"| DbErr["Postgres error"]
    C -->|"Passes"| Saved(["Saved"])
```

## Alternative Names

```mermaid
flowchart TD
    Add(["An admin or the load adds a name for a Food"]) --> U{"Same name already on this Food,<br/>ignoring case?<br/>(unique index on food_id, lower(name))"}
    U -->|"Yes"| Refused["Refused"]
    U -->|"No"| Row["INSERT food_alternative_names<br/>(source sheet, rename or import)"]
    Row --> Same["The same name may exist on another Food"]
    Del(["The Food row is deleted"]) -->|"ON DELETE CASCADE"| Gone["Its names go too"]
```

## Hierarchy Match (planned, ADR-0036)

```mermaid
flowchart TD
    Line(["Recipe ingredient on Food F"]) --> Kind{"Is F a Parent Food?"}
    Kind -->|"Yes"| Any["Met by pantry stock of any Child Food of F"]
    Kind -->|"No (Child or Standalone)"| Exact["Met only by stock of F itself"]
    Any --> Via["Stock counts through a Food Pantry Item's Food<br/>or a Product Pantry Item's Linked Food"]
    Exact --> Via
    Via --> Sib["Sibling Child Foods never match each other"]
    Via --> Users["Used by the suggestion email, Prepare Meal<br/>deduction and the shopping list gap-fill"]
```
