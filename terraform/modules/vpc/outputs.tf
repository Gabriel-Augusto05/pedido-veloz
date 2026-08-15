output "vpc_id" {
  value = aws_vpc.this.id
}

# No modulo final (com terraform-aws-modules/vpc/aws), expor:
# output "private_subnet_ids" { value = module.vpc.private_subnets }
output "private_subnet_ids" {
  description = "Placeholder ate a integracao do modulo oficial de VPC"
  value       = []
}
