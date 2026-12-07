-- sync-next logs "refresh_requested" (who pressed Refresh now) with the service role.
grant insert on audit_log to service_role;
