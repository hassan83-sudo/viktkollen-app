-- Match the existing withdrawal API locale allowlist.
alter table billing.contract_withdrawals drop constraint contract_withdrawals_locale_check, add constraint contract_withdrawals_locale_check check (locale in ('sv', 'en', 'ar', 'de'));
