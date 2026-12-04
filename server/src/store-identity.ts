export const storePublicId = (column: string) => `CONCAT('MD',LPAD(${column},GREATEST(8,CHAR_LENGTH(${column})),'0'))`
