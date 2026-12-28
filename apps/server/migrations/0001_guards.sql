-- Silinemeyen ve değiştirilemeyen kayıtlar: kural yalnız kodda değil veritabanında da durur.
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER line_events_no_update BEFORE UPDATE ON line_events BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER line_events_no_delete BEFORE DELETE ON line_events BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER day_closures_no_update BEFORE UPDATE ON day_closures BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER day_closures_no_delete BEFORE DELETE ON day_closures BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER bills_no_delete BEFORE DELETE ON bills BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER fiscal_records_no_delete BEFORE DELETE ON fiscal_records BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER stock_movements_no_update BEFORE UPDATE ON stock_movements BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER stock_movements_no_delete BEFORE DELETE ON stock_movements BEGIN SELECT RAISE(ABORT, 'append_only'); END;--> statement-breakpoint
CREATE TRIGGER sent_lines_no_delete BEFORE DELETE ON order_lines WHEN OLD.status <> 'draft' BEGIN SELECT RAISE(ABORT, 'append_only'); END;
