-- =========================================================================
-- AeroNetB Aerospace SCMS - Triggers
-- File: 02_triggers.sql
-- =========================================================================
-- Implements:
--   T1: Certification immutability (DDD NFR2)
--   T2: Automatic updated_at maintenance on lifecycle tables
--   T3: Approval gating: a certification can only be flagged immutable
--       after it has been approved.
-- =========================================================================


-- -------------------------------------------------------------------------
-- T1: Enforce certification immutability (DDD NFR2)
-- -------------------------------------------------------------------------
-- Once a certification's is_immutable flag is set to TRUE, no subsequent
-- UPDATE or DELETE is permitted at the database level. This complements
-- (rather than replaces) application-level enforcement — defence in depth.
--
-- Note: BEFORE UPDATE compares OLD.is_immutable (the existing row value).
-- If the existing row was already immutable, we block. The single allowed
-- transition is FALSE → TRUE (the act of sealing it).

CREATE OR REPLACE FUNCTION fn_enforce_certification_immutability()
RETURNS TRIGGER AS $$
BEGIN
    -- Block any UPDATE on a row that is already immutable.
    IF TG_OP = 'UPDATE' AND OLD.is_immutable = TRUE THEN
        RAISE EXCEPTION
            'Certification % is immutable and cannot be modified (NFR2).',
            OLD.certification_id
            USING ERRCODE = '23514';   -- check_violation
    END IF;

    -- Block any DELETE on an immutable row.
    IF TG_OP = 'DELETE' AND OLD.is_immutable = TRUE THEN
        RAISE EXCEPTION
            'Certification % is immutable and cannot be deleted (NFR2).',
            OLD.certification_id
            USING ERRCODE = '23514';
    END IF;

    -- For DELETE we still return OLD; for UPDATE we return NEW.
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_certifications_immutable_update
    BEFORE UPDATE ON certifications
    FOR EACH ROW
    EXECUTE FUNCTION fn_enforce_certification_immutability();

CREATE TRIGGER trg_certifications_immutable_delete
    BEFORE DELETE ON certifications
    FOR EACH ROW
    EXECUTE FUNCTION fn_enforce_certification_immutability();


-- -------------------------------------------------------------------------
-- T2: Generic updated_at maintenance
-- -------------------------------------------------------------------------
-- Any table with an updated_at column gets this trigger. Eliminates the
-- common bug of forgetting to set updated_at in application code.

CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Attach to all tables that have updated_at.
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_suppliers_updated_at
    BEFORE UPDATE ON suppliers
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_part_baseline_specs_updated_at
    BEFORE UPDATE ON part_baseline_specs
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_purchase_orders_updated_at
    BEFORE UPDATE ON purchase_orders
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();


-- -------------------------------------------------------------------------
-- T3: Gate the is_immutable flag — only an APPROVED certification can be
--      sealed. Prevents accidentally locking an unapproved draft.
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION fn_gate_certification_seal()
RETURNS TRIGGER AS $$
BEGIN
    -- Only check on transition FALSE → TRUE (the sealing event).
    IF TG_OP = 'UPDATE'
       AND NEW.is_immutable = TRUE
       AND OLD.is_immutable = FALSE THEN
        IF NEW.approved_at IS NULL OR NEW.approved_by_emp_id IS NULL THEN
            RAISE EXCEPTION
                'Cannot seal certification %: must be approved first.',
                NEW.certification_id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_certifications_gate_seal
    BEFORE UPDATE ON certifications
    FOR EACH ROW
    EXECUTE FUNCTION fn_gate_certification_seal();


-- =========================================================================
-- Trigger test cases (manual verification — comment back in to test):
-- =========================================================================
-- -- 1. Insert a draft certification, approve it, then seal it. OK.
-- INSERT INTO certifications (delivered_item_id) VALUES (1);
-- UPDATE certifications SET approved_at = NOW(), approved_by_emp_id = 1
--   WHERE certification_id = 1;
-- UPDATE certifications SET is_immutable = TRUE WHERE certification_id = 1;
--
-- -- 2. Try to update an immutable cert. Should fail with NFR2 message.
-- UPDATE certifications SET certification_doc_ref = 'tampered.pdf'
--   WHERE certification_id = 1;
--
-- -- 3. Try to seal an unapproved cert. Should fail with gate message.
-- INSERT INTO certifications (delivered_item_id) VALUES (2);
-- UPDATE certifications SET is_immutable = TRUE WHERE certification_id = 2;
-- =========================================================================
