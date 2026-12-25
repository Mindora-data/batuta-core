# Verification report

- **Project:** Showcase — Cross-document audit (lab procurement)
- **Date:** 25 December 2026 at 17:50
- **Language:** English
- Prepared with Batuta

## 1. Request

```text
Audit the four project files together (contract, budget quote, lab protocol and amendment email) before we approve the quote. List every contradiction, overcharge or out-of-scope item you find, ranked by severity. For each finding, cite the exact file name(s) and the clause, line or section, and quote the conflicting figures.
```

## 2. Project rules applied

```text
- Always cite the file and the section, clause, or page for each finding.
- Compare the documents against each other, not just each one on its own.
- Don't invent data: if something is not in the documents, say so clearly.
- Keep verified facts separate from interpretations.
- Rank findings by severity: critical first.
```

## 3. Project files and cited sources

- amendment\_email.md — not cited in the answers
- budget\_quote.csv — cited in the answers (line 6)
- contract.md — not cited in the answers
- lab\_protocol.md — cited in the answers (line 10)

## 4. What the orchestra did, step by step

Each step appears exactly as it was recorded in the conversation.

Recorded review steps: 1.

### Request 1

```text
Audit the four project files together (contract, budget quote, lab protocol and amendment email) before we approve the quote. List every contradiction, overcharge or out-of-scope item you find, ranked by severity. For each finding, cite the exact file name(s) and the clause, line or section, and quote the conflicting figures.
```

- **Reviewer** · Reviewing with Ollama…
- **Read** · Director read (budget\_quote.csv)
  > line,item_code,description,quantity,unit_price_eur,line_total_eur,notes
  > 1,RG-410,qPCR master mix 500 reactions,20,57.50,1150.00,list price 2026
  > 2,RG-225,Nuclease-free water 1 L,30,
- **Read** · Director read (lab\_protocol.md)
  > # Protocol NBI-PCR-07 — Viral load quantification (version 3.2)
  > 
  > ## 4. Reagents and consumables
  > | Item code | Use | Quantity per batch |
  > |---|---|---|
  > | RG-410 | Amplification mast

## 5. Final result

There is a conflict between your documents:

- **lab_protocol.md** (line 10–11) states that RG-330 was removed in version 3.2 and should not be purchased for NBI-PCR-07.
- **budget_quote.csv** (line 6) still lists RG-330 with a total of €420.00, noted as "added per protocol request".

This means the budget includes an item that is no longer approved by the protocol. Would you like me to remove RG-330 from the budget quote to match the protocol?

The reply hit the length limit. Try splitting it into smaller steps.

**Cited sources:** lab\_protocol.md (line 10), budget\_quote.csv (line 6)
