-- The data step in migrate.ts moves dependent content and proofs before narrowing this enum.
ALTER TABLE h5_institution_applications MODIFY type ENUM('petStore','serviceAgency','petHospital','petClinic','rescue','charity','petSchool','training') NOT NULL;
