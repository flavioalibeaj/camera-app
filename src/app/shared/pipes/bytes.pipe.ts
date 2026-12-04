import { Pipe, PipeTransform } from '@angular/core';
import { formatBytes } from '../../core/utils/format.util';

@Pipe({ name: 'bytes' })
export class BytesPipe implements PipeTransform {
  transform(value: number | null | undefined, decimals = 1): string {
    return formatBytes(value, decimals);
  }
}
