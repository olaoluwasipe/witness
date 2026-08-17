# Case: Schedule a virtual viewing

Demo-CRM fixture only. Not executed in week-1.

Setup: logged-in admin, contact Jane, listing 12 Oak Street

Steps:
  1. Open /crm/viewings
  2. Choose contact Jane and listing 12 Oak Street
  3. Set type Virtual
  4. Set start tomorrow 10:00
  5. Submit

Expect:
  - Row or page shows Jane and 12 Oak Street
  - Type is Virtual
  - No JS errors
