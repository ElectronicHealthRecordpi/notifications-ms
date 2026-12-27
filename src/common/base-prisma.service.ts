import { HttpStatus, Logger, OnModuleInit } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { PrismaClient } from '@prisma/client';

export abstract class BasePrismaService
  extends PrismaClient
  implements OnModuleInit
{
  protected abstract readonly logger: Logger;

  async onModuleInit() {
    let retries = 5;
    while (retries > 0) {
      try {
        await this.$connect();
        break;
      } catch (error) {
        retries--;
        if (retries === 0) throw error;
        console.log(`DB not ready, retrying... (${retries} left)`);
        await new Promise((res) => setTimeout(res, 3000)); // espera 3s
      }
    }
  }
  /**
   * Throws RpcException(NOT_FOUND) if the record does not exist.
   */
  protected async ensureExists(
    delegate: { findUnique(args: any): any },
    id: string,
    entityName: string,
  ): Promise<void> {
    const record = await delegate.findUnique({ where: { id } });
    if (!record) {
      this.logger.error(`${entityName} con ID ${id} no encontrado`);
      throw new RpcException({
        status: HttpStatus.NOT_FOUND,
        message: `${entityName} con ID ${id} no encontrado`,
      });
    }
  }

  /**
   * Returns paginated results with meta: { total, page, lastPage }.
   */
  protected async findPaginated<T>(
    delegate: {
      findMany(args: any): Promise<T[]>;
      count(args?: any): Promise<number>;
    },
    page: number = 1,
    limit: number = 20,
    options?: { where?: any; include?: any; orderBy?: any },
  ): Promise<{
    data: T[];
    meta: { total: number; page: number; lastPage: number };
  }> {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      delegate.findMany({
        where: options?.where,
        include: options?.include,
        orderBy: options?.orderBy,
        skip,
        take: limit,
      }),
      delegate.count({ where: options?.where }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit) || 1,
      },
    };
  }
}
