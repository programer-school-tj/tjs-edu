BEGIN;

-- Ensure each institution has one saved workbook per type, academic year and period.
-- Keep the most recently updated document if legacy duplicates already exist.
WITH ranked_documents AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY institution_id, document_type, academic_year, period_key
      ORDER BY updated_at DESC, created_at DESC, id DESC
    ) AS duplicate_rank
  FROM institution_form_documents
)
DELETE FROM institution_form_documents AS documents
USING ranked_documents
WHERE documents.id = ranked_documents.id
  AND ranked_documents.duplicate_rank > 1;

CREATE UNIQUE INDEX IF NOT EXISTS institution_form_documents_unique_scope_idx
  ON institution_form_documents (
    institution_id,
    document_type,
    academic_year,
    period_key
  );

COMMIT;
