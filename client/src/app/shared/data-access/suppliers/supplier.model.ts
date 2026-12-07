export interface Supplier {
  id: number;
  name: string;
  supNum: number;
  contactEmail?: string;
  phoneNumber?: string;
  address?: string;
}

export interface CreateSupplierDto {
  name: string;
  supNum: number;
  contactEmail?: string;
  phoneNumber?: string;
  address?: string;
}
