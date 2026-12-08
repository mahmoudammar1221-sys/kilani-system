-- المرحلة 6: الموردين وأصنافهم وأسعار الشراء منهم. آمن للتشغيل أكتر من مرة.
CREATE TABLE IF NOT EXISTS supplier_products (
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id)  ON DELETE CASCADE,
  cost_c      BIGINT  NOT NULL CHECK (cost_c >= 0),
  PRIMARY KEY (supplier_id, product_id)
);
