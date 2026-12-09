-- Dados comerciais aprovados; não altera contatos nem pedidos.
INSERT INTO "StoreSetting" ("key","value","updatedAt") VALUES
('name','RM MOTOS',CURRENT_TIMESTAMP),
('legalName','RM MOTOS LTDA',CURRENT_TIMESTAMP),
('cnpj','62.413.762/0001-77',CURRENT_TIMESTAMP),
('stateRegistration','1272588-92',CURRENT_TIMESTAMP),
('segment','PEÇAS E ACESSÓRIOS',CURRENT_TIMESTAMP),
('address','ESTRADA DE ÁGUAS COMPRIDAS',CURRENT_TIMESTAMP),
('number','630',CURRENT_TIMESTAMP),
('complement','',CURRENT_TIMESTAMP),
('neighborhood','ÁGUAS COMPRIDAS',CURRENT_TIMESTAMP),
('city','OLINDA',CURRENT_TIMESTAMP),
('state','PE',CURRENT_TIMESTAMP),
('zipCode','53160-800',CURRENT_TIMESTAMP),
('addressConfirmed','true',CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "value"=EXCLUDED."value","updatedAt"=CURRENT_TIMESTAMP;
