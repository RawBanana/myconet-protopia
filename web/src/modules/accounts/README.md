# Accounts and logins (`/admin/accounts`, a tab of People)

Every account the community has with others: what it's for, where to sign in, whose it is, who has the second step and the
recovery codes, what it costs, and a note for the next person. **No passwords, codes or keys**: those live in the password
manager, and an account links to its entry there. `private.looks_secret()` refuses text that looks like one.

- Database: `instance/migrations/20270407900000_protopia_accounts.sql`. Nobody reads the tables; the functions decide.
  Admins see and change everything, people an admin lets in see (or change) everything, someone named on an account sees it.
- `accounts_board()` is the list without logins. `account_read()` gives the rest and writes down who opened or copied it.
- `shared_account_log` is only ever added to. Changes are written by a trigger, so SQL changes are in it too.
- Hand over (`/handover`) lists the accounts a leaving person holds, their second steps and recovery codes included.
- `accounts.ts` has the words and the handover text; `supabase/tests/accounts-boundary.sql` checks the rules.
